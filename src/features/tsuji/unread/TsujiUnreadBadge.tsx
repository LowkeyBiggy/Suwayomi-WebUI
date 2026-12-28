/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import Typography from '@mui/material/Typography';
import { styled } from '@mui/material/styles';
import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import type { MangaCardMode } from '@/features/manga/Manga.types.ts';
import { useMetadataServerSettings } from '@/features/settings/services/ServerSettingsMetadata.ts';
import { getTsujiUnreadTwins } from '@/features/tsuji/unread/unreadTwins.ts';

/** Matches upstream's unread `Badge` in MangaBadges: it stands in for it. */
const UnreadBadge = styled(Typography)(({ theme }) => ({
    paddingInline: theme.spacing(0.3),
    backgroundColor: theme.palette.primary.main,
    color: theme.palette.primary.contrastText,
}));

/**
 * The card's unread badge for a title with chapters listed in two scans: chapters left, not rows. MangaCard hides
 * upstream's badge for these titles, so this one follows upstream's rule for showing it.
 */
export const TsujiUnreadBadge = ({
    manga,
    mode,
}: {
    manga: Parameters<typeof getTsujiUnreadTwins>[0];
    mode: MangaCardMode;
}) => {
    const { t } = useLingui();
    const {
        settings: { showUnreadBadge },
    } = useMetadataServerSettings();
    const twins = getTsujiUnreadTwins(manga);

    if (!twins || !((showUnreadBadge && mode === 'default') || mode === 'duplicate')) {
        return null;
    }

    const { chapters, rows } = twins;
    return (
        <UnreadBadge
            className="tsuji-unread-badge"
            title={t`${plural(chapters, { one: '# chapter', other: '# chapters' })} (${rows} with both scans)`}
        >
            {chapters}
        </UnreadBadge>
    );
};
