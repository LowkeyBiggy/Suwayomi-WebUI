/*
 * Copyright (C) Contributors to the Suwayomi project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import FormLabel from '@mui/material/FormLabel';
import Stack from '@mui/material/Stack';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useLingui } from '@lingui/react/macro';
import { STALLED_MONTH_OPTIONS } from '@/features/tsuji/recs/stalled.ts';

/** "No new chapter in": off, 3+ or 6+ months, for the statuses that never got marked as finished or paused. */
export const StalledFilter = ({
    months,
    onChange,
    note,
}: {
    months: number;
    onChange: (months: number) => void;
    note: string;
}) => {
    const { t } = useLingui();
    const label = t`No new chapter in`;
    return (
        <Stack sx={{ gap: 1, alignItems: 'flex-start' }}>
            <FormLabel>{label}</FormLabel>
            <ToggleButtonGroup
                size="small"
                exclusive
                aria-label={label}
                value={months}
                onChange={(_, value: number | null) => onChange(value ?? 0)}
            >
                {STALLED_MONTH_OPTIONS.map((value) => (
                    <ToggleButton key={value} value={value}>
                        {value === 0 ? t`Off` : t`${value}+ months`}
                    </ToggleButton>
                ))}
            </ToggleButtonGroup>
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                {note}
            </Typography>
        </Stack>
    );
};
