using System.Globalization;
using System.IO.Compression;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using MyApp.Api.Storage;

namespace MyApp.Api.Cards;

public sealed record UgoiraFrame(string? File, int Delay);

public sealed record UgoiraImportRequest(string? Url, string? Referer, string? PageUrl, string? Title, List<UgoiraFrame>? Frames);

/// <summary>
/// Builds an MP4 from an animation given as a zip of frames plus each frame's delay (Pixiv's "ugoira")
/// and saves it as a media card. The zip is either downloaded by nodeck (JSON body with `url`, through
/// the same guarded client as /api/cards/import-url) or uploaded (multipart: `file`, `frames`, `title`).
/// Every frame is shown for exactly its delay (ffmpeg's concat demuxer with durations, variable frame rate).
/// </summary>
public static partial class UgoiraImport
{
    public const int MaxFrames = 5000;
    public const int MaxDelayMilliseconds = 60_000;
    private static readonly TimeSpan EncodeTimeout = TimeSpan.FromMinutes(10);

    [GeneratedRegex(@"^[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}\.(jpe?g|png|gif|webp)$", RegexOptions.IgnoreCase)]
    private static partial Regex FrameName();

    public static async Task<IResult> ImportAsync(
        HttpRequest httpRequest,
        CardRepository repository,
        PreviewService previewService,
        IConfiguration configuration,
        CancellationToken cancellationToken)
    {
        if (!CardEndpoints.TryReadCreationKey(httpRequest, out var key, out var keyError))
            return Results.BadRequest(new { error = keyError });
        var maxBytes = UploadLimits.MaxBytes(configuration);
        var work = Path.Combine(Path.GetTempPath(), $"nodeck-ugoira-{Guid.NewGuid():N}");
        Directory.CreateDirectory(work);
        try
        {
            var zipPath = Path.Combine(work, "frames.zip");
            string? title;
            List<UgoiraFrame>? frames;
            string sourceName;
            var metadata = new JsonObject();

            if (httpRequest.HasFormContentType)
            {
                var form = await httpRequest.ReadFormAsync(cancellationToken);
                var upload = form.Files.GetFile("file");
                if (upload is null) return Results.BadRequest(new { error = "file (the frames zip) is required." });
                try { frames = JsonSerializer.Deserialize<List<UgoiraFrame>>(form["frames"].ToString(), JsonOptions); }
                catch (JsonException) { return Results.BadRequest(new { error = "frames must be a JSON array of { file, delay }." }); }
                title = form["title"].ToString();
                sourceName = upload.FileName;
                await using var output = File.Create(zipPath);
                await upload.CopyToAsync(output, cancellationToken);
            }
            else
            {
                UgoiraImportRequest? request;
                try { request = await httpRequest.ReadFromJsonAsync<UgoiraImportRequest>(JsonOptions, cancellationToken); }
                catch (JsonException) { return Results.BadRequest(new { error = "The body must be JSON or multipart form data." }); }
                if (request is null || !MediaUrlImport.TryHttpUrl(request.Url, out var url))
                    return Results.BadRequest(new { error = "url must be an absolute http or https URL of at most 2048 characters." });
                Uri? referer = null;
                if (!string.IsNullOrWhiteSpace(request.Referer) && !MediaUrlImport.TryHttpUrl(request.Referer, out referer))
                    return Results.BadRequest(new { error = "referer must be an absolute http or https URL." });
                Uri? page = null;
                if (!string.IsNullOrWhiteSpace(request.PageUrl) && !MediaUrlImport.TryHttpUrl(request.PageUrl, out page))
                    return Results.BadRequest(new { error = "pageUrl must be an absolute http or https URL." });
                frames = request.Frames;
                title = request.Title;
                // Check the frame list before downloading anything.
                if (ValidateFrames(frames) is { } early) return Results.BadRequest(new { error = early });
                var download = await MediaUrlImport.DownloadAsync(url, referer, page, zipPath, maxBytes, cancellationToken);
                if (download.Error is not null) return download.Error;
                sourceName = download.FileName;
                metadata["imported_from_url"] = url.AbsoluteUri;
            }

            if (ValidateFrames(frames) is { } frameError) return Results.BadRequest(new { error = frameError });
            var listPath = Path.Combine(work, "frames.txt");
            var extractError = ExtractFrames(zipPath, frames!, work, listPath, maxBytes);
            if (extractError is not null) return Results.BadRequest(new { error = extractError });

            var outputPath = Path.Combine(work, "animation.mp4");
            var result = await MediaProcess.RunProcessAsync("ffmpeg", EncodeArguments(frames!, listPath, outputPath), EncodeTimeout);
            if (result.ExitCode != 0 || !File.Exists(outputPath))
                return Results.BadRequest(new { error = $"Could not build the animation: {result.StandardError.Trim()}" });

            var totalMilliseconds = frames!.Sum(frame => (long)frame.Delay);
            metadata["animation_source"] = "ugoira";
            metadata["animation_frames"] = frames!.Count;
            metadata["animation_duration_ms"] = totalMilliseconds;
            var stem = Path.GetFileNameWithoutExtension(sourceName);
            var fileName = $"{(string.IsNullOrEmpty(stem) ? "animation" : stem)}.mp4";
            return await MediaUrlImport.CreateMediaCardAsync(outputPath, fileName, new FileInfo(outputPath).Length,
                string.IsNullOrWhiteSpace(title) ? null : title.Trim(), key, metadata, repository, previewService,
                cancellationToken);
        }
        finally
        {
            try { Directory.Delete(work, recursive: true); } catch (IOException) { }
        }
    }

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    /// <summary>
    /// Exact timing: at a constant rate of 1000/gcd(delays) frames per second every delay is a whole number
    /// of frames, so each frame starts exactly when its delay says. Above 120 fps (odd delays) the video keeps
    /// millisecond timestamps instead. The output is cut at the total duration.
    /// </summary>
    public static List<string> EncodeArguments(IReadOnlyList<UgoiraFrame> frames, string listPath, string outputPath)
    {
        var step = frames.Select(frame => frame.Delay).Aggregate(Gcd);
        var total = frames.Sum(frame => (long)frame.Delay) / 1000.0;
        var arguments = new List<string>
        {
            "-hide_banner", "-loglevel", "error", "-y",
            "-f", "concat", "-safe", "0", "-i", listPath,
            // H.264 needs even sizes.
            "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2:flags=lanczos,format=yuv420p",
        };
        if (1000.0 / step <= 120)
            arguments.AddRange(["-fps_mode", "cfr", "-r", $"1000/{step}"]);
        else
            arguments.AddRange(["-fps_mode", "vfr", "-enc_time_base", "1/1000", "-video_track_timescale", "1000"]);
        arguments.AddRange([
            "-t", total.ToString("0.###", CultureInfo.InvariantCulture),
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "16",
            "-movflags", "+faststart", "-an", outputPath,
        ]);
        return arguments;
    }

    private static int Gcd(int a, int b) => b == 0 ? a : Gcd(b, a % b);

    internal static string? ValidateFrames(IReadOnlyList<UgoiraFrame>? frames)
    {
        if (frames is null || frames.Count is < 1 or > MaxFrames)
            return $"frames must list 1 to {MaxFrames} frames.";
        foreach (var frame in frames)
        {
            if (frame.File is null || !FrameName().IsMatch(frame.File) || frame.File.Contains(".."))
                return "Every frame needs a plain image file name (jpg, png, gif or webp) from the zip.";
            if (frame.Delay is < 1 or > MaxDelayMilliseconds)
                return $"Every frame delay must be 1 to {MaxDelayMilliseconds} milliseconds.";
        }
        return null;
    }

    /// <summary>Copies the listed frames out of the zip under safe names and writes the concat list.</summary>
    private static string? ExtractFrames(string zipPath, IReadOnlyList<UgoiraFrame> frames, string directory,
        string listPath, long maxBytes)
    {
        ZipArchive archive;
        try { archive = ZipFile.OpenRead(zipPath); }
        catch (InvalidDataException) { return "The file is not a zip archive."; }
        using (archive)
        {
            var entries = archive.Entries.Where(entry => !entry.FullName.EndsWith('/'))
                .GroupBy(entry => entry.FullName, StringComparer.Ordinal)
                .ToDictionary(group => group.Key, group => group.First(), StringComparer.Ordinal);
            var list = new StringBuilder("ffconcat version 1.0\n");
            long total = 0;
            var extracted = new Dictionary<string, string>(StringComparer.Ordinal);
            string? last = null;
            for (var index = 0; index < frames.Count; index++)
            {
                var frame = frames[index];
                if (!extracted.TryGetValue(frame.File!, out var local))
                {
                    if (!entries.TryGetValue(frame.File!, out var entry))
                        return $"The zip has no frame named {frame.File}.";
                    total += entry.Length;
                    if (total > maxBytes) return "The frames are larger than the upload limit.";
                    local = $"f{extracted.Count:D6}{Path.GetExtension(frame.File)!.ToLowerInvariant()}";
                    entry.ExtractToFile(Path.Combine(directory, local));
                    extracted[frame.File!] = local;
                }
                var seconds = (frame.Delay / 1000.0).ToString("0.###", CultureInfo.InvariantCulture);
                list.Append($"file '{local}'\nduration {seconds}\n");
                last = local;
            }
            // The concat demuxer drops the last duration unless the last file is listed once more.
            list.Append($"file '{last}'\n");
            File.WriteAllText(listPath, list.ToString());
        }
        return null;
    }
}
