using System.Text.Json;
using System.Text.Json.Nodes;
using MySqlConnector;
using MyApp.Api.Analysis;
using MyApp.Api.Storage;

namespace MyApp.Api.Cards;

public static class CardEndpoints
{
    internal const int TooEarlyStatusCode = 425;

    public static IEndpointRouteBuilder MapCardEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/cards");

        group.MapPost("", CreateCardAsync);
        group.MapPost("/collections", CreateExistingCollectionAsync);
        group.MapPost("/import-url", MediaUrlImport.ImportAsync);
        group.MapPost("/import-ugoira", UgoiraImport.ImportAsync);
        group.MapPost("/duplicates", FindDuplicatesAsync);
        group.MapPost("/{id:long}/children/{childId:long}/move", MoveChildAsync);
        group.MapGet("/creation-requests/{scope}/{key}", GetCreationRequestAsync);
        group.MapGet("", ListCardsAsync);
        group.MapGet("/random", GetRandomCardAsync);
        group.MapGet("/{id:long}", GetCardAsync);
        group.MapPut("/{id:long}", UpdateCardAsync);
        group.MapPut("/{id:long}/preview", UpdatePreviewStartAsync);
        group.MapPut("/{id:long}/children", UpdateCollectionChildrenAsync);
        group.MapGet("/{id:long}/deletion-impact", GetDeletionImpactAsync);
        group.MapDelete("/{id:long}", DeleteCardAsync);
        group.MapGet("/{id:long}/content", GetCardContentAsync);
        group.MapGet("/{id:long}/playback", GetCardPlaybackAsync);
        group.MapGet("/{id:long}/preview", GetCardPreviewAsync);
        group.MapGet("/{id:long}/poster", GetCardPosterAsync);
        group.MapGet("/{id:long}/analysis", GetAnalysisStatusAsync);
        group.MapGet("/{id:long}/speech-analysis", GetSpeechAnalysisStatusAsync);

        return app;
    }

    private static async Task<IResult> GetAnalysisStatusAsync(
        long id, AnalysisQueueRepository queue, CancellationToken cancellationToken)
    {
        var status = await queue.GetStatusAsync(id, cancellationToken);
        return status is null ? Results.NotFound(new { error = "Image analysis job not found." }) :
            Results.Ok(status);
    }

    private static async Task<IResult> GetSpeechAnalysisStatusAsync(
        long id, SpeechAnalysisQueueRepository queue, CancellationToken cancellationToken)
    {
        var status = await queue.GetStatusAsync(id, cancellationToken);
        return status is null ? Results.NotFound(new { error = "Speech analysis job not found." }) :
            Results.Ok(status);
    }

    private static async Task<IResult> CreateExistingCollectionAsync(
        HttpRequest httpRequest, CreateExistingCollectionRequest request, CardRepository repository)
    {
        if (!TryReadCreationKey(httpRequest, out var key, out var keyError))
            return Results.BadRequest(new { error = keyError });
        try
        {
            var creation = key is null ? null : new CardCreationRequest(
                "collection", key, CardCreationHash.Collection(request));
            var result = await repository.CreateCollectionFromExistingAsync(request, creation);
            return CreationResponse(result);
        }
        catch (InvalidOperationException exception)
        {
            return Results.BadRequest(new { error = exception.Message });
        }
        catch (MySqlException exception) when (IsRetryableLockError(exception))
        {
            return Results.StatusCode(TooEarlyStatusCode);
        }
    }

    private static async Task<IResult> GetCreationRequestAsync(
        string scope, string key, CardRepository repository)
    {
        if (scope is not ("media" or "collection") || !IsCanonicalUuid(key))
            return Results.BadRequest(new { error = "Scope must be media or collection and key must be a canonical UUID." });
        var result = await repository.GetCreationResultAsync(new CardCreationRequest(scope, key, []));
        return result.Status switch
        {
            CardCreationStatus.Replayed => Results.Ok(result.Card),
            CardCreationStatus.Gone => Results.StatusCode(StatusCodes.Status410Gone),
            _ => Results.NotFound(new { error = "Creation request not found." }),
        };
    }

    internal static IResult CreationResponse(CardCreationResult result) => result.Status switch
    {
        CardCreationStatus.Created => Results.Created($"/api/cards/{result.Card!.Id}", result.Card),
        CardCreationStatus.Replayed => Results.Ok(result.Card),
        CardCreationStatus.Conflict => Results.Conflict(new { error = "Idempotency key was used with a different request." }),
        CardCreationStatus.Gone => Results.StatusCode(StatusCodes.Status410Gone),
        _ => Results.StatusCode(StatusCodes.Status503ServiceUnavailable),
    };

    internal static bool TryReadCreationKey(HttpRequest request, out string? key, out string? error)
    {
        key = null;
        error = null;
        if (!request.Headers.TryGetValue("Idempotency-Key", out var values)) return true;
        var candidate = values.ToString();
        if (!IsCanonicalUuid(candidate))
        {
            error = "Idempotency-Key must be a canonical UUID.";
            return false;
        }
        key = candidate;
        return true;
    }

    private static bool IsCanonicalUuid(string value) =>
        Guid.TryParseExact(value, "D", out var parsed) &&
        string.Equals(value, parsed.ToString("D"), StringComparison.Ordinal);

    internal static bool IsRetryableLockError(MySqlException exception) =>
        exception.Number is 1205 or 1213;

    private static async Task<IResult> UpdateCollectionChildrenAsync(
        long id, UpdateCollectionChildrenRequest request, CardRepository repository)
    {
        try
        {
            var card = await repository.UpdateCollectionChildrenAsync(id, request.ChildCardIds, request.MoveFromOtherCollections);
            return card is null ? Results.NotFound(new { error = "Card not found." }) : Results.Ok(card);
        }
        catch (InvalidOperationException exception)
        {
            return Results.BadRequest(new { error = exception.Message });
        }
    }

    private static async Task<IResult> MoveChildAsync(
        long id, long childId, MoveChildRequest request, CardRepository repository)
    {
        var (status, error) = await repository.MoveChildAsync(id, childId, request.TargetParentId, request.Position);
        return status switch
        {
            MoveChildStatus.Moved => Results.NoContent(),
            MoveChildStatus.NotFound => Results.NotFound(new { error }),
            _ => Results.BadRequest(new { error }),
        };
    }

    private static async Task<IResult> FindDuplicatesAsync(DuplicatesRequest request, CardRepository repository)
    {
        var hashes = request.Sha256;
        if (hashes is null || hashes.Count is < 1 or > 500)
            return Results.BadRequest(new { error = "sha256 must contain 1 to 500 entries." });
        var normalized = new List<string>();
        foreach (var hash in hashes)
        {
            if (hash is null || hash.Length != 64 || !hash.All(Uri.IsHexDigit))
                return Results.BadRequest(new { error = "Every sha256 entry must be 64 hexadecimal characters." });
            normalized.Add(hash.ToLowerInvariant());
        }
        var matches = await repository.FindDuplicatesAsync(normalized.Distinct().ToList());
        return Results.Ok(new { matches = matches.Select(m => new { sha256 = m.Sha256, cardIds = m.CardIds }) });
    }

    private static async Task<IResult> GetDeletionImpactAsync(long id, CardRepository repository)
    {
        var impact = await repository.GetDeletionImpactAsync(id);
        return impact is null ? Results.NotFound(new { error = "Card not found." }) : Results.Ok(impact);
    }

    private static async Task<IResult> CreateCardAsync(
        HttpRequest request,
        CardRepository repository,
        PreviewService previewService)
    {
        if (!TryReadCreationKey(request, out var key, out var keyError))
            return Results.BadRequest(new { error = keyError });
        if (!request.HasFormContentType)
        {
            return Results.BadRequest(new { error = "Card creation requires multipart form data." });
        }

        var form = await request.ReadFormAsync();
        var type = form["type"].ToString().Trim();

        if (!CardTypes.IsSupportedCardType(type))
        {
            return Results.BadRequest(new { error = $"Unsupported card type '{type}'." });
        }

        if (type is "tag" or "source")
        {
            return Results.BadRequest(new { error = "Create tags and sources through their catalog endpoints." });
        }

        if (key is not null && type != "media")
            return Results.BadRequest(new { error = "Idempotency-Key is supported only for media cards here." });

        var title = NormalizeOptionalString(form["title"].ToString());

        if (!TryReadOptionalJsonObject(form["properties"].ToString(), out var propertiesJson, out var propertiesError))
        {
            return Results.BadRequest(new { error = propertiesError });
        }

        if (!TryReadRelations(form["relations"].ToString(), out var relations, out var relationsError))
        {
            return Results.BadRequest(new { error = relationsError });
        }

        var metadata = new JsonObject
        {
            ["created_at"] = DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ"),
        };

        try
        {
            if (type is "comic" or "set")
            {
                var images = ReadImageFiles(form);

                if (images.Count < 1)
                {
                    return Results.BadRequest(new { error = $"{type} cards require at least one file." });
                }

                var createdCollection = await repository.CreateCollectionAsync(
                    new CreateCardCollectionData(type, title, propertiesJson, metadata, images, relations),
                    previewService.SaveMediaAndCreatePreviewAsync,
                    previewService.DeleteCardFiles);

                return Results.Created($"/api/cards/{createdCollection.Id}", createdCollection);
            }

            var image = form.Files.GetFile("image") ?? form.Files.GetFile("file");

            if (image is not null && type != "media")
            {
                return Results.BadRequest(new { error = "Media uploads are only supported for media cards." });
            }

            var creation = key is null ? null : new CardCreationRequest("media", key,
                await CardCreationHash.MediaAsync(type, title, propertiesJson, relations, image,
                    request.HttpContext.RequestAborted));
            var created = await repository.CreateAsync(
                new CreateCardData(type, title, propertiesJson, metadata, relations),
                async cardId => image is null
                    ? null
                    : await previewService.SaveMediaAndCreatePreviewAsync(cardId, image),
                previewService.DeleteCardFiles,
                creation);

            return CreationResponse(created);
        }
        catch (JsonException exception)
        {
            return Results.BadRequest(new { error = exception.Message });
        }
        catch (InvalidOperationException exception)
        {
            return Results.BadRequest(new { error = exception.Message });
        }
        catch (MySqlException exception) when (IsRetryableLockError(exception))
        {
            return Results.StatusCode(TooEarlyStatusCode);
        }
    }

    private static async Task<IResult> ListCardsAsync(
        CardRepository repository,
        string? type,
        string? mediaType,
        string? media_type,
        string? types,
        string? tags,
        string? source,
        string? catalog_tags,
        string? catalog_source,
        string? search,
        string? exclude_contained_media,
        string? collapse_pages,
        string? sort,
        string? order,
        int? limit,
        int? offset,
        string? deck_id,
        string? include_total,
        HttpResponse response)
    {
        if (!TryReadTypes(type, types, out var requestedTypes, out var typeError))
        {
            return Results.BadRequest(new { error = typeError });
        }
        if (limit is < 1 or > 200 || offset < 0)
            return Results.BadRequest(new { error = "limit must be 1–200 and offset must be nonnegative." });

        long? deckId = null;
        if (deck_id is not null)
        {
            if (!long.TryParse(deck_id, out var parsedDeckId) || parsedDeckId < 1)
                return Results.BadRequest(new { error = "deck_id must be a positive integer." });
            deckId = parsedDeckId;
        }
        var effectiveSort = string.IsNullOrWhiteSpace(sort)
            ? (deckId is null ? "created_at" : "position")
            : sort;
        if (deckId is null && string.Equals(effectiveSort, "position", StringComparison.OrdinalIgnoreCase))
            return Results.BadRequest(new { error = "sort=position requires deck_id." });

        CardListPage cards;
        try
        {
            cards = await repository.ListPageAsync(new CardListQuery(
                requestedTypes,
                mediaType ?? media_type,
                search,
                IsTruthy(exclude_contained_media),
                ParseLongList(tags),
                ParseLongOrNull(source),
                ParseLongList(catalog_tags),
                ParseLongOrNull(catalog_source),
                effectiveSort,
                order ?? "desc",
                limit ?? 200,
                offset ?? 0,
                deckId,
                Paging.WantsTotal(include_total),
                IsTruthy(collapse_pages)));
        }
        catch (KeyNotFoundException)
        {
            return Results.NotFound(new { error = "Deck not found." });
        }

        if (cards.Total is long total) Paging.SetTotal(response, total);
        return Results.Ok(cards.Items);
    }

    /// <summary>
    /// A random card ID for the same filters as the card list. Without a type it picks a media,
    /// comic or set; outside a deck it skips pages of comics and sets unless exclude_contained_media=false.
    /// </summary>
    private static async Task<IResult> GetRandomCardAsync(
        CardRepository repository,
        string? type,
        string? media_type,
        string? types,
        string? catalog_tags,
        string? catalog_source,
        string? search,
        string? exclude_contained_media,
        string? collapse_pages,
        string? deck_id,
        string? exclude)
    {
        if (!TryReadTypes(type, types, out var requestedTypes, out var typeError))
            return Results.BadRequest(new { error = typeError });
        long? deckId = null;
        if (deck_id is not null)
        {
            if (!long.TryParse(deck_id, out var parsedDeckId) || parsedDeckId < 1)
                return Results.BadRequest(new { error = "deck_id must be a positive integer." });
            deckId = parsedDeckId;
        }
        long? excludeId = null;
        if (exclude is not null)
        {
            if (!long.TryParse(exclude, out var parsedExclude) || parsedExclude < 1)
                return Results.BadRequest(new { error = "exclude must be a positive card ID." });
            excludeId = parsedExclude;
        }
        // In a deck every member counts, pages included, unless asked otherwise.
        var excludePages = exclude_contained_media is null ? deckId is null : IsTruthy(exclude_contained_media);

        long? id;
        try
        {
            id = await repository.GetRandomIdAsync(new CardListQuery(
                requestedTypes.Count > 0 ? requestedTypes : ["media", "comic", "set"],
                media_type,
                search,
                excludePages,
                [],
                null,
                ParseLongList(catalog_tags),
                ParseLongOrNull(catalog_source),
                "id",
                "asc",
                DeckId: deckId,
                CollapsePages: IsTruthy(collapse_pages)), excludeId);
        }
        catch (KeyNotFoundException)
        {
            return Results.NotFound(new { error = "Deck not found." });
        }
        return id is long cardId
            ? Results.Ok(new { id = cardId })
            : Results.NotFound(new { error = "No card matches these filters." });
    }

    private static async Task<IResult> GetCardAsync(CardRepository repository, long id)
    {
        var card = await repository.GetByIdAsync(id);

        return card is null ? Results.NotFound(new { error = "Card not found." }) : Results.Ok(card);
    }

    private static async Task<IResult> UpdateCardAsync(
        HttpRequest request,
        CardRepository repository,
        PreviewService previewService,
        long id)
    {
        if (!request.HasFormContentType)
        {
            return Results.BadRequest(new { error = "Card update requires multipart form data." });
        }

        var currentCard = await repository.GetByIdAsync(id);

        if (currentCard is null)
        {
            return Results.NotFound(new { error = "Card not found." });
        }

        var form = await request.ReadFormAsync();
        var requestedType = NormalizeOptionalString(form["type"].ToString());

        if (requestedType is not null && requestedType != currentCard.Type)
        {
            return Results.BadRequest(new { error = "Card type cannot be changed." });
        }

        var image = form.Files.GetFile("image") ?? form.Files.GetFile("file");

        if (image is not null && currentCard.Type != "media")
        {
            return Results.BadRequest(new { error = "Media uploads are only supported for media cards." });
        }

        var title = NormalizeOptionalString(form["title"].ToString());

        if (!TryReadOptionalJsonObject(form["properties"].ToString(), out var propertiesJson, out var propertiesError))
        {
            return Results.BadRequest(new { error = propertiesError });
        }

        if (!TryReadRelations(form["relations"].ToString(), out var relations, out var relationsError))
        {
            return Results.BadRequest(new { error = relationsError });
        }

        try
        {
            PendingCardFileReplacement? replacement = null;

            if (image is not null)
            {
                replacement = await previewService.PrepareMediaReplacementAsync(id, image);
            }

            Func<Task>? promoteAssets = replacement is null ? null : replacement.PromoteAsync;
            Action? rollbackAssets = replacement is null ? null : replacement.Rollback;
            Action? cleanupPromotedAssets = replacement is null ? null : replacement.CleanupAfterCommit;

            var updated = await repository.UpdateAsync(
                id,
                new UpdateCardData(title, propertiesJson, relations, replacement?.Assets),
                promoteAssets,
                rollbackAssets,
                cleanupPromotedAssets);

            return updated is null ? Results.NotFound(new { error = "Card not found." }) : Results.Ok(updated);
        }
        catch (JsonException exception)
        {
            return Results.BadRequest(new { error = exception.Message });
        }
        catch (InvalidOperationException exception)
        {
            return Results.BadRequest(new { error = exception.Message });
        }
    }

    private static async Task<IResult> UpdatePreviewStartAsync(
        long id,
        JsonElement request,
        CardRepository repository,
        PreviewService previewService)
    {
        if (request.ValueKind != JsonValueKind.Object ||
            !request.TryGetProperty("startSeconds", out var startElement) ||
            startElement.ValueKind is not (JsonValueKind.Number or JsonValueKind.Null) ||
            (startElement.ValueKind == JsonValueKind.Number && !startElement.TryGetDouble(out _)))
        {
            return Results.BadRequest(new { error = "startSeconds must be a number or null." });
        }

        var startSeconds = startElement.ValueKind == JsonValueKind.Null ? (double?)null : startElement.GetDouble();
        try
        {
            var card = await repository.UpdatePreviewStartAsync(id, startSeconds, previewService.PreparePreviewOverrideAsync);
            return card is null ? Results.NotFound(new { error = "Card not found." }) : Results.Ok(card);
        }
        catch (InvalidOperationException exception)
        {
            return Results.BadRequest(new { error = exception.Message });
        }
    }

    private static async Task<IResult> DeleteCardAsync(
        CardRepository repository,
        PreviewService previewService,
        long id,
        bool delete_contents = false)
    {
        var deletedCardIds = await repository.DeleteAsync(id, delete_contents);

        if (deletedCardIds.Count == 0)
        {
            return Results.NotFound(new { error = "Card not found." });
        }

        foreach (var deletedCardId in deletedCardIds)
        {
            previewService.DeleteCardFiles(deletedCardId);
        }

        return Results.NoContent();
    }

    private static async Task<IResult> GetCardContentAsync(
        CardRepository repository,
        PreviewService previewService,
        long id)
    {
        var card = await repository.GetByIdAsync(id);
        var contentPath = card?.Metadata["content_path"]?.GetValue<string>();

        if (contentPath is null)
        {
            return Results.NotFound(new { error = "Card content not found." });
        }

        var stream = previewService.OpenRead(contentPath);

        return stream is null
            ? Results.NotFound(new { error = "Card content file not found." })
            : Results.File(stream, previewService.GetContentType(contentPath), enableRangeProcessing: true);
    }

    private static async Task<IResult> GetCardPlaybackAsync(
        CardRepository repository,
        PreviewService previewService,
        long id)
    {
        var card = await repository.GetByIdAsync(id);
        var playbackPath = card?.Metadata["playback_path"]?.GetValue<string>();
        if (playbackPath is null)
            return Results.NotFound(new { error = "Card playback file not found." });

        var stream = previewService.OpenRead(playbackPath);
        return stream is null
            ? Results.NotFound(new { error = "Card playback file not found." })
            : Results.File(stream, previewService.GetContentType(playbackPath), enableRangeProcessing: true);
    }

    private static async Task<IResult> GetCardPreviewAsync(
        CardRepository repository,
        PreviewService previewService,
        long id)
    {
        var card = await repository.GetByIdAsync(id);

        if (card?.PreviewUrl is null)
        {
            return Results.NotFound(new { error = "Card preview not found." });
        }

        var previewPath = card.Metadata["preview_path"]?.GetValue<string>();

        if (previewPath is null)
        {
            return Results.NotFound(new { error = "Card preview path not found." });
        }

        var stream = previewService.OpenRead(previewPath);

        return stream is null
            ? Results.NotFound(new { error = "Card preview file not found." })
            : Results.File(stream, previewService.GetContentType(previewPath), enableRangeProcessing: true);
    }

    private static async Task<IResult> GetCardPosterAsync(
        CardRepository repository,
        PreviewService previewService,
        long id)
    {
        var card = await repository.GetByIdAsync(id);
        var posterPath = card?.Metadata["poster_path"]?.GetValue<string>();
        if (posterPath is null)
            return Results.NotFound(new { error = "Card poster not found." });

        var stream = previewService.OpenRead(posterPath);
        return stream is null
            ? Results.NotFound(new { error = "Card poster file not found." })
            : Results.File(stream, previewService.GetContentType(posterPath), enableRangeProcessing: true);
    }

    private static bool TryReadOptionalJsonObject(
        string? rawJson,
        out string? normalizedJson,
        out string? error)
    {
        normalizedJson = null;
        error = null;

        if (string.IsNullOrWhiteSpace(rawJson))
        {
            return true;
        }

        try
        {
            var node = JsonNode.Parse(rawJson);

            if (node is not JsonObject)
            {
                error = "JSON value must be an object.";
                return false;
            }

            normalizedJson = node.ToJsonString();

            return true;
        }
        catch (JsonException)
        {
            error = "JSON value is invalid.";
            return false;
        }
    }

    private static bool TryReadRelations(
        string? rawJson,
        out IReadOnlyList<CreateRelationData> relations,
        out string? error)
    {
        relations = [];
        error = null;

        if (string.IsNullOrWhiteSpace(rawJson))
        {
            return true;
        }

        try
        {
            var node = JsonNode.Parse(rawJson);

            if (node is not JsonArray array)
            {
                error = "Relations JSON must be an array.";
                return false;
            }

            var parsedRelations = new List<CreateRelationData>();

            foreach (var item in array)
            {
                if (item is not JsonObject relation)
                {
                    error = "Each relation must be an object.";
                    return false;
                }

                var toCardId = relation["toCardId"]?.GetValue<long>()
                    ?? relation["to_card_id"]?.GetValue<long>()
                    ?? 0;
                var relationType = relation["relationType"]?.GetValue<string>()
                    ?? relation["relation_type"]?.GetValue<string>()
                    ?? "";

                if (toCardId <= 0)
                {
                    error = "Relation target card ID is required.";
                    return false;
                }

                if (!CardTypes.IsSupportedRelationType(relationType))
                {
                    error = $"Unsupported relation type '{relationType}'.";
                    return false;
                }

                JsonNode? propertiesNode = relation["properties"];

                if (propertiesNode is not null && propertiesNode is not JsonObject)
                {
                    error = "Relation properties must be an object.";
                    return false;
                }

                parsedRelations.Add(new CreateRelationData(
                    toCardId,
                    relationType,
                    propertiesNode?.ToJsonString(),
                    new JsonObject
                    {
                        ["created_at"] = DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ"),
                    }));
            }

            relations = parsedRelations;

            return true;
        }
        catch (JsonException)
        {
            error = "Relations JSON is invalid.";
            return false;
        }
    }

    private static string? NormalizeOptionalString(string value)
    {
        return string.IsNullOrWhiteSpace(value) ? null : value.Trim();
    }

    private static IReadOnlyList<IFormFile> ReadImageFiles(IFormCollection form)
    {
        var images = form.Files.GetFiles("images");

        if (images.Count > 0)
        {
            return images;
        }

        return form.Files.ToList();
    }

    private static bool TryReadTypes(
        string? type,
        string? types,
        out IReadOnlyList<string> requestedTypes,
        out string? error)
    {
        requestedTypes = [];
        error = null;

        var rawTypes = new List<string>();

        if (!string.IsNullOrWhiteSpace(type))
        {
            rawTypes.Add(type);
        }

        if (!string.IsNullOrWhiteSpace(types))
        {
            rawTypes.AddRange(types.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries));
        }

        foreach (var requestedType in rawTypes)
        {
            if (!CardTypes.IsSupportedCardType(requestedType))
            {
                error = $"Unsupported card type '{requestedType}'.";
                return false;
            }
        }

        requestedTypes = rawTypes.Distinct(StringComparer.OrdinalIgnoreCase).ToList();

        return true;
    }

    private static bool IsTruthy(string? value)
    {
        return value is not null && (
            string.Equals(value, "true", StringComparison.OrdinalIgnoreCase)
            || string.Equals(value, "1", StringComparison.OrdinalIgnoreCase)
            || string.Equals(value, "yes", StringComparison.OrdinalIgnoreCase));
    }

    private static IReadOnlyList<long> ParseLongList(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return [];
        }

        return value
            .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(item => long.TryParse(item, out var parsed) ? parsed : 0)
            .Where(item => item > 0)
            .Distinct()
            .ToList();
    }

    private static long? ParseLongOrNull(string? value) =>
        long.TryParse(value, out var parsed) && parsed > 0 ? parsed : null;
}
