/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import Box from '@mui/material/Box';
import { useLingui } from '@lingui/react/macro';
import { StalledFilter } from '@/features/tsuji/recs/components/StalledFilter.tsx';

/** Upstream hook (LibraryOptionsPanel, under Status): titles without a new chapter for months. */
export const TsujiLibraryStalledFilter = ({
    months,
    onChange,
}: {
    months: number | null | undefined;
    onChange: (months: number) => void;
}) => {
    const { t } = useLingui();
    return (
        <Box sx={{ mt: 2 }}>
            <StalledFilter
                months={months ?? 0}
                onChange={onChange}
                note={t`Titles not marked completed or cancelled that went quiet, shown together with the statuses ticked above. A source that stopped updating can look the same.`}
            />
        </Box>
    );
};
