<?php

return [
    'not_active' => 'Payments can only be recorded on an active agreement.',
    'locked' => 'Payments on a closed agreement can no longer be changed.',
    'handed_over' => 'The goods have been handed over, so payments can no longer be changed. Undo the hand-over first.',
    'over_remaining' => 'The amount cannot be more than the remaining :remaining. The total price is fixed.',
    'id_taken' => 'This payment id is already used by another agreement.',
    'riel_too_small' => 'This riel amount is worth less than one cent.',
    'riel_over_remaining' => 'That is more than the remaining :remaining (:riel at this rate). The total price is fixed.',
    'carried_over' => 'Carried over from :number (model swap).',
    'slips_too_many' => 'A payment can have at most :max slip photos. Remove one to add another.',
    'confirmed_locked' => 'The owner has confirmed this payment, so only the owner can change it.',
    'confirm_stale' => ':name changed this payment after you opened it. Check it again.',
    'confirm_stale_unknown' => 'This payment changed after you opened it. Check it again.',
];
