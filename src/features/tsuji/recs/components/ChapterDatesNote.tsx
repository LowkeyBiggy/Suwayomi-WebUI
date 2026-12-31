/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import Typography from '@mui/material/Typography';
import { useLingui } from '@lingui/react/macro';

/** The stalled filter is on but Comick, which has the chapter dates, can't be reached: why titles are missing. */
export const ChapterDatesNote = ({ isShown }: { isShown: boolean }) => {
    const { t } = useLingui();
    return isShown ? (
        <Typography variant="caption" role="status" sx={{ color: 'text.secondary' }}>
            {t`Comick didn't answer with chapter dates, so stalled titles are missing for now.`}
        </Typography>
    ) : null;
};
