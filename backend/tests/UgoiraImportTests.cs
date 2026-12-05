using System.Diagnostics;
using System.Globalization;
using System.IO.Compression;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using MyApp.Api.Cards;
using SixLabors.ImageSharp;
using SixLabors.ImageSharp.PixelFormats;

namespace MyApp.Api.Tests;

[Collection("Collection database")]
public sealed class UgoiraImportTests
{
    private static readonly object[] Frames =
    [
        new { file = "000000.png", delay = 100 },
        new { file = "000001.png", delay = 250 },
        new { file = "000002.png", delay = 50 },
    ];

    [DatabaseFact]
    public async Task AnUploadedFramesZipBecomesAnMp4WithEachFramesOwnDuration()
    {
        await using var host = await ApiTestHost.CreateAsync();

        using var response = await Upload(host, Zip(), JsonSerializer.Serialize(Frames), "Blinking");

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        var card = await response.Content.ReadFromJsonAsync<JsonElement>();
        var metadata = card.GetProperty("metadata");
        Assert.Equal("Blinking", card.GetProperty("title").GetString());
        Assert.Equal("video", metadata.GetProperty("media_type").GetString());
        Assert.Equal("video/mp4", metadata.GetProperty("mime_type").GetString());
        Assert.Equal("ugoira", metadata.GetProperty("animation_source").GetString());
        Assert.Equal(3, metadata.GetProperty("animation_frames").GetInt32());
        Assert.Equal(400, metadata.GetProperty("animation_duration_ms").GetInt64());
        // 17×13 frames are padded down to even sizes for H.264.
        Assert.Equal(16, metadata.GetProperty("width").GetInt32());
        Assert.Equal(12, metadata.GetProperty("height").GetInt32());

        var file = Directory.GetFiles(Path.Combine(host.AppDataRoot, "cards", card.GetProperty("id").GetInt64().ToString()), "original.*").Single();
        var (starts, duration) = await Probe(file);
        // 100, 250 and 50 ms at 20 fps: 2 + 5 + 1 frames, 50 ms apart, 400 ms in all.
        Assert.Equal(Enumerable.Range(0, 8).Select(index => Math.Round(index * 0.05, 3)), starts.Select(value => Math.Round(value, 3)));
        Assert.Equal(0.4, duration, 0.001);
        // The picture changes exactly on time: red until 100 ms, green until 350 ms, then blue.
        Assert.Equal('r', await ColorOfFrameAt(file, 0.05));
        Assert.Equal('g', await ColorOfFrameAt(file, 0.10));
        Assert.Equal('g', await ColorOfFrameAt(file, 0.30));
        Assert.Equal('b', await ColorOfFrameAt(file, 0.35));
    }

    [DatabaseFact]
    public async Task NodeckDownloadsTheZipItselfWithTheReferer()
    {
        await using var site = await MediaUrlImportTests.FileSite.StartAsync(Zip());
        await using var host = await ApiTestHost.CreateAsync();
        var key = Guid.NewGuid().ToString("D");

        using var first = await PostJson(host, new { url = site.Url("/frames.zip"), referer = site.Url("/page"), pageUrl = site.Url("/page"), frames = Frames }, key);
        using var replay = await PostJson(host, new { url = site.Url("/frames.zip"), referer = site.Url("/page"), pageUrl = site.Url("/page"), frames = Frames }, key);
        using var noReferer = await PostJson(host, new { url = site.Url("/frames.zip"), pageUrl = site.Url("/page"), frames = Frames });

        Assert.Equal(HttpStatusCode.Created, first.StatusCode);
        var card = await first.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(site.Url("/frames.zip"), card.GetProperty("metadata").GetProperty("imported_from_url").GetString());
        Assert.Equal(HttpStatusCode.OK, replay.StatusCode);
        Assert.Equal(card.GetProperty("id").GetInt64(), (await replay.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt64());
        Assert.Equal(HttpStatusCode.BadGateway, noReferer.StatusCode);
    }

    [DatabaseFact]
    public async Task UnsafeOrInconsistentFramesAreRefused()
    {
        await using var site = await MediaUrlImportTests.FileSite.StartAsync(Zip());
        await using var host = await ApiTestHost.CreateAsync();

        var cases = new[]
        {
            JsonSerializer.Serialize(new[] { new { file = "../000000.png", delay = 100 } }),
            JsonSerializer.Serialize(new[] { new { file = "missing.png", delay = 100 } }),
            JsonSerializer.Serialize(new[] { new { file = "000000.png", delay = 0 } }),
            JsonSerializer.Serialize(new[] { new { file = "000000.txt", delay = 100 } }),
            "[]",
            "not json",
        };
        foreach (var frames in cases)
        {
            using var response = await Upload(host, Zip(), frames, null);
            Assert.True(response.StatusCode == HttpStatusCode.BadRequest, $"{frames}: {response.StatusCode}");
        }
        using var notZip = await Upload(host, [1, 2, 3, 4], JsonSerializer.Serialize(Frames), null);
        Assert.Equal(HttpStatusCode.BadRequest, notZip.StatusCode);
        // The download is guarded like /api/cards/import-url: a private address of another page is refused.
        using var blocked = await PostJson(host, new { url = site.Url("/frames.zip"), referer = site.Url("/page"), pageUrl = "https://example.org/", frames = Frames });
        Assert.Equal(HttpStatusCode.BadRequest, blocked.StatusCode);
        Assert.Equal(0, (await host.Client.GetFromJsonAsync<JsonElement>("/api/cards")).GetArrayLength());
    }

    private static Task<HttpResponseMessage> Upload(ApiTestHost host, byte[] zip, string frames, string? title)
    {
        var form = new MultipartFormDataContent
        {
            { new ByteArrayContent(zip), "file", "123_ugoira1920x1080.zip" },
            { new StringContent(frames), "frames" },
        };
        if (title is not null) form.Add(new StringContent(title), "title");
        return host.Client.PostAsync("/api/cards/import-ugoira", form);
    }

    private static Task<HttpResponseMessage> PostJson(ApiTestHost host, object body, string? key = null)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/cards/import-ugoira") { Content = JsonContent.Create(body) };
        if (key is not null) request.Headers.Add("Idempotency-Key", key);
        return host.Client.SendAsync(request);
    }

    private static byte[] Zip()
    {
        using var stream = new MemoryStream();
        using (var archive = new ZipArchive(stream, ZipArchiveMode.Create, leaveOpen: true))
        {
            var colors = new[] { new Rgba32(220, 40, 40), new Rgba32(40, 200, 40), new Rgba32(40, 40, 220) };
            for (var index = 0; index < colors.Length; index++)
            {
                using var image = new Image<Rgba32>(17, 13, colors[index]);
                using var entry = archive.CreateEntry($"{index:D6}.png").Open();
                image.SaveAsPng(entry);
            }
        }
        return stream.ToArray();
    }

    [Fact]
    public void OddDelaysKeepMillisecondTimestamps()
    {
        var even = UgoiraImport.EncodeArguments([new("a.png", 100), new("b.png", 40)], "list", "out.mp4");
        var odd = UgoiraImport.EncodeArguments([new("a.png", 101), new("b.png", 40)], "list", "out.mp4");

        Assert.Equal("1000/20", even[even.IndexOf("-r") + 1]);
        Assert.Equal("0.14", even[even.IndexOf("-t") + 1]);
        Assert.DoesNotContain("-r", odd);
        Assert.Equal("1/1000", odd[odd.IndexOf("-enc_time_base") + 1]);
        Assert.Equal("0.141", odd[odd.IndexOf("-t") + 1]);
    }

    /// <summary>The dominant colour ('r', 'g' or 'b') of the frame that starts at `seconds`.</summary>
    private static async Task<char> ColorOfFrameAt(string file, double seconds)
    {
        var startInfo = new ProcessStartInfo("ffmpeg")
        {
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            // -ss after -i returns the first frame starting at or after the time; a millisecond earlier hits this frame.
            ArgumentList = { "-v", "error", "-i", file, "-ss", (seconds - 0.001).ToString(CultureInfo.InvariantCulture), "-frames:v", "1",
                "-f", "rawvideo", "-pix_fmt", "rgb24", "-" },
        };
        using var process = Process.Start(startInfo)!;
        using var memory = new MemoryStream();
        await process.StandardOutput.BaseStream.CopyToAsync(memory);
        await process.WaitForExitAsync();
        var bytes = memory.ToArray();
        long r = 0, g = 0, b = 0;
        for (var i = 0; i + 2 < bytes.Length; i += 3) { r += bytes[i]; g += bytes[i + 1]; b += bytes[i + 2]; }
        return r >= g && r >= b ? 'r' : g >= b ? 'g' : 'b';
    }

    /// <summary>Start time of every frame and the file's duration, read with ffprobe.</summary>
    private static async Task<(double[] Starts, double Duration)> Probe(string file)
    {
        var startInfo = new ProcessStartInfo("ffprobe")
        {
            RedirectStandardOutput = true,
            ArgumentList = { "-v", "error", "-select_streams", "v:0", "-show_entries", "frame=best_effort_timestamp_time:format=duration", "-of", "json", file },
        };
        using var process = Process.Start(startInfo)!;
        var output = await process.StandardOutput.ReadToEndAsync();
        await process.WaitForExitAsync();
        var json = JsonDocument.Parse(output).RootElement;
        var starts = json.GetProperty("frames").EnumerateArray()
            .Select(frame => double.Parse(frame.GetProperty("best_effort_timestamp_time").GetString()!, CultureInfo.InvariantCulture)).ToArray();
        var duration = double.Parse(json.GetProperty("format").GetProperty("duration").GetString()!, CultureInfo.InvariantCulture);
        return (starts, duration);
    }
}
