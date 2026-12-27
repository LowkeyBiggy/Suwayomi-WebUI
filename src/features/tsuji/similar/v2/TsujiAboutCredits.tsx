/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import ListItemText from '@mui/material/ListItemText';
import { useLingui } from '@lingui/react/macro';
import { ListItemLink } from '@/base/components/lists/ListItemLink.tsx';
import { MANGABAKA_ATTRIBUTION, MANGABAKA_URL } from '@/features/tsuji/similar/v2/similarApi.ts';

/** About page, under Links: MangaBaka's credit in full (its data is CC BY-NC-SA 4.0; Similar v2). */
export const TsujiAboutCredits = () => {
    const { t } = useLingui();
    return (
        <ListItemLink to={MANGABAKA_URL} target="_blank" rel="noreferrer">
            <ListItemText primary={t`Data: MangaBaka`} secondary={MANGABAKA_ATTRIBUTION} />
        </ListItemLink>
    );
};
