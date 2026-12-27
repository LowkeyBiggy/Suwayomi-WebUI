/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import type { RecMedia, RecTag } from '@/features/tsuji/recs/Recs.types.ts';

/*
 * AniList GraphQL documents (plain strings: external API, sent with fetch, not Apollo).
 * Every media list selects MEDIA_FIELDS so Similar and Discover share one card shape (RecMedia).
 */

export const MEDIA_FIELDS = `
    fragment TsujiMedia on Media {
        id
        idMal
        siteUrl
        title { userPreferred english romaji }
        coverImage { large }
        description(asHtml: false)
        averageScore
        meanScore
        popularity
        favourites
        countryOfOrigin
        format
        status
        chapters
        isAdult
        startDate { year month day }
        tags { name rank category isMediaSpoiler isGeneralSpoiler isAdult }
    }
`;

export const SEED_QUERY = `
    ${MEDIA_FIELDS}
    query TsujiSimilarSeed($id: Int) {
        Media(id: $id, type: MANGA) {
            id
            idMal
            title { userPreferred english romaji }
            synonyms
            tags { name rank category isMediaSpoiler isGeneralSpoiler isAdult }
            recommendations(sort: RATING_DESC, perPage: 25) {
                nodes { rating mediaRecommendation { ...TsujiMedia } }
            }
        }
    }
`;

export type SeedResponse = {
    Media: {
        id: number;
        idMal: number | null;
        title?: { userPreferred: string | null; english: string | null; romaji: string | null } | null;
        synonyms?: string[] | null;
        tags: RecTag[] | null;
        recommendations: { nodes: { rating: number | null; mediaRecommendation: RecMedia | null }[] } | null;
    } | null;
};

/** Seed tags asked for in tag recall (one AniList page each). */
export const RECALL_TAG_COUNT = 4;

/**
 * Tag recall and MAL-id mapping share one request to save the rate budget. Recall asks one aliased page per seed tag
 * (`t0`..`t3`): AniList's `tag_in` must match every tag, so three tags at once found almost nothing but the seed
 * (Similar v2: 9 of 22 seeds). The pages are merged and scored by the seed tags each title came back for.
 */
export const buildHydrateQuery = (tagCount: number) => {
    const tags = Array.from({ length: tagCount }, (_, index) => `t${index}`);
    const variables = tags.map((alias) => `$${alias}: String, `).join('');
    const pages = tags
        .map(
            (alias) => `${alias}: Page(perPage: 25) {
            media(tag: $${alias}, type: MANGA, sort: [POPULARITY_DESC], minimumTagRank: 60) { ...TsujiMedia }
        }`,
        )
        .join('\n        ');
    return `
    ${MEDIA_FIELDS}
    query TsujiSimilarHydrate(${variables}$malIds: [Int], $withMal: Boolean!) {
        ${pages}
        mal: Page(perPage: 25) @include(if: $withMal) {
            media(idMal_in: $malIds, type: MANGA) { ...TsujiMedia }
        }
    }
`;
};

export type HydrateResponse = {
    mal?: { media: RecMedia[] | null } | null;
} & Partial<Record<`t${number}`, { media: RecMedia[] | null } | null>>;

export const BY_MAL_QUERY = `
    query TsujiByMal($idMal: Int) {
        Media(idMal: $idMal, type: MANGA) { id }
    }
`;

export type ByMalResponse = { Media: { id: number } | null };

export const SEARCH_QUERY = `
    query TsujiSearch($search: String) {
        Page(perPage: 10) {
            media(search: $search, type: MANGA) {
                id
                title { romaji english native userPreferred }
                synonyms
            }
        }
    }
`;

export type SearchResponse = {
    Page: {
        media:
            | {
                  id: number;
                  title: {
                      romaji: string | null;
                      english: string | null;
                      native: string | null;
                      userPreferred: string | null;
                  } | null;
                  synonyms: (string | null)[] | null;
              }[]
            | null;
    } | null;
};

export const TAG_CATALOG_QUERY = `
    query TsujiTagCatalog {
        MediaTagCollection { name description category isAdult }
        GenreCollection
    }
`;

export type CatalogTag = { name: string; description: string | null; category: string | null; isAdult: boolean | null };

export type TagCatalogResponse = { MediaTagCollection: CatalogTag[] | null; GenreCollection: string[] | null };

const DISCOVER_FILTER_VARIABLES = `
    $genreIn: [String], $genreNotIn: [String], $tagIn: [String], $tagNotIn: [String],
    $formatNotIn: [MediaFormat], $statusIn: [MediaStatus], $country: CountryCode, $minScore: Int, $isAdult: Boolean
`;

const DISCOVER_FILTER_ARGUMENTS = `
    type: MANGA, genre_in: $genreIn, genre_not_in: $genreNotIn, tag_in: $tagIn, tag_not_in: $tagNotIn,
    minimumTagRank: 18, format_not_in: $formatNotIn, status_in: $statusIn, countryOfOrigin: $country,
    averageScore_greater: $minScore, isAdult: $isAdult
`;

export const DISCOVER_PAGE_QUERY = `
    ${MEDIA_FIELDS}
    query TsujiDiscoverPage($page: Int, $perPage: Int, $sort: [MediaSort], ${DISCOVER_FILTER_VARIABLES}) {
        Page(page: $page, perPage: $perPage) {
            pageInfo { hasNextPage }
            media(sort: $sort, ${DISCOVER_FILTER_ARGUMENTS}) { ...TsujiMedia }
        }
    }
`;

export type DiscoverPageResponse = {
    Page: { pageInfo: { hasNextPage: boolean | null } | null; media: RecMedia[] | null } | null;
};
