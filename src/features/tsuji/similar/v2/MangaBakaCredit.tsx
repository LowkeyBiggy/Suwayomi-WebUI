/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import Link from '@mui/material/Link';
import { useLingui } from '@lingui/react/macro';
import { MANGABAKA_ATTRIBUTION, MANGABAKA_URL } from '@/features/tsuji/similar/v2/similarApi.ts';

/** "Data: MangaBaka" in Similar's header: MangaBaka's licence (CC BY-NC-SA 4.0) asks for the credit. */
export const MangaBakaCredit = ({ url }: { url?: string | null }) => {
    const { t } = useLingui();
    return (
        <Link
            href={url ?? MANGABAKA_URL}
            target="_blank"
            rel="noopener noreferrer"
            variant="caption"
            color="text.secondary"
            underline="hover"
            title={MANGABAKA_ATTRIBUTION}
            sx={{ whiteSpace: 'nowrap' }}
        >
            {t`Data: MangaBaka`}
        </Link>
    );
};
