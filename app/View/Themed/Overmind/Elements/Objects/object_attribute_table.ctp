<?php
/**
 * An object's attributes as an index table: the row under an object that its
 * expand button opens, in the event's Objects tab and in the objects index.
 *
 * Parameters:
 *   attrs              array  the object's attributes, as the Objects tab loads them
 *   canEdit            bool   may modify the object's event
 *   canTag             bool   may tag the object's attributes
 *   mayGraph           bool   may add to a workspace
 *   enrichmentEnabled  bool   Plugin.Enrichment_services_enable
 *   cortexEnabled      bool   Plugin.Cortex_services_enable
 *   readonly           bool   for a page that has not loaded the attribute's
 *                             event: no selection box and no action menu, the
 *                             IDS and correlation states without their toggles
 *   attrColumns        array  optional: which columns to draw, in order. Lets
 *                             the event's Objects tab drop the columns its
 *                             attributes leave empty so every expanded object
 *                             shares one grid. Absent: every column.
 *   attrWidths         array  optional: column key => width %, so the tables
 *                             lay out identically and line up down the page.
 *                             Absent: derived from attrColumns.
 *   omitHeader         bool   skip the per-object header row, for a caller that
 *                             draws a single shared header over them instead.
 *
 * Read from the view: $baseurl, $me.
 */
$canEdit = !empty($canEdit);
$canTag = !empty($canTag);
$mayGraph = !empty($mayGraph);
$enrichmentEnabled = !empty($enrichmentEnabled);
$cortexEnabled = !empty($cortexEnabled);
$readonly = !empty($readonly);

/*
 * The columns, in order, and the share of the width each takes. The widths are
 * weights normalised to 100% so every table lays out the same and their columns
 * line up; the caller may hand its own so the shared header matches too.
 */
$allCols = ['select', 'value', 'category', 'type', 'tags', 'galaxy', 'ids',
    'correlate', 'related', 'feed', 'sightings', 'analyst', 'actions'];
$cols = !empty($attrColumns)
    ? array_values(array_intersect($allCols, (array)$attrColumns))
    : $allCols;
if ($readonly) {
    $cols = array_values(array_diff($cols, ['select', 'actions']));
}
if (empty($attrWidths)) {
    $weights = [
        'select' => 4, 'value' => 24, 'category' => 13, 'type' => 8, 'tags' => 11,
        'galaxy' => 11, 'ids' => 5, 'correlate' => 6, 'related' => 12, 'feed' => 12,
        'sightings' => 13, 'analyst' => 10, 'actions' => 5,
    ];
    $sum = 0;
    foreach ($cols as $col) {
        $sum += $weights[$col] ?? 8;
    }
    $sum = $sum ?: 1;
    $attrWidths = [];
    foreach ($cols as $col) {
        $attrWidths[$col] = round((($weights[$col] ?? 8) / $sum) * 100, 4);
    }
}
$has = array_flip($cols);
// A fixed column layout — and the colgroup that pins it — is only for a table
// that shares a grid with others (the event's Objects tab). A lone table keeps
// the auto layout it had, which lets a narrow card scroll rather than squeeze.
$fixed = !empty($attrColumns) || !empty($attrWidths) || !empty($omitHeader);
$labels = [
    'select' => '', 'value' => __('Value'), 'category' => __('Category'),
    'type' => __('Type'), 'tags' => __('Tags'), 'galaxy' => __('Galaxy'),
    'ids' => __('IDS'), 'correlate' => __('Correlate'),
    'related' => __('Related Events'), 'feed' => __('Feed hits'),
    'sightings' => __('Sightings'), 'analyst' => __('Analyst data'),
    'actions' => __('Actions'),
];
?>
<?php if (!empty($attrs)): ?>
<div class="table-responsive">
    <table class="table table-hover align-middle mb-0 ix-table oi-attrs-table<?= $fixed ? ' oi-attrs-table--fixed' : '' ?>">
        <?php if ($fixed): ?>
        <colgroup>
            <?php foreach ($cols as $col): ?>
                <col class="oi-c-<?= h($col) ?>" style="width:<?= $attrWidths[$col] ?>%">
            <?php endforeach; ?>
        </colgroup>
        <?php endif; ?>
        <?php if (empty($omitHeader)): ?>
        <thead>
            <tr>
                <?php foreach ($cols as $col): ?>
                    <th<?= $col === 'actions' ? ' class="me-2"' : '' ?>><?= $labels[$col] ?></th>
                <?php endforeach; ?>
            </tr>
        </thead>
        <?php endif; ?>
        <tbody>
        <?php foreach (
            $attrs as $attr
        ): ?>
        <?php $attrId = (int)$attr['id']; ?>
            <tr data-primary-id="<?= $attrId ?>"<?php if (
                !empty($attr['deleted'])
            ): ?> class="ov-attr-deleted"<?php
            endif; ?>>

                <?php if (isset($has['select'])): ?>
                <!-- Checkbox -->
                <td>
                    <div class="d-inline-flex align-items-center
                                checkbox-actions-wrapper
                                checkbox-index">
                        <input
                            type="checkbox"
                            class="item-checkbox form-check-input
                                   mass-select mt-0"
                            data-item-id="<?= $attrId ?>"
                            data-can-delete="<?= $canEdit ? '1' : '0' ?>"
                            <?php if ($mayGraph && empty($attr['deleted'])): ?>
                            data-graph-item="<?= h(json_encode(['type' => 'Attribute', 'uuid' => $attr['uuid'], 'label' => $attr['value']])) ?>"
                            <?php endif; ?>
                        >
                    </div>
                </td>
                <?php endif; ?>

                <?php if (isset($has['value'])): ?>
                <!-- Value: distribution badge + value + comment via attribute_value -->
                <td class="text-break">
                    <?php echo $this->element(
                        'genericElementsBS5/IndexTable/Fields/attribute_value',
                        [
                            'row'   => ['Attribute' => $attr],
                            'field' => ['data_path' => 'Attribute'],
                        ]
                    ); ?>
                </td>
                <?php endif; ?>

                <?php if (isset($has['category'])): ?>
                <!-- Category + Relation (merged) -->
                <td>
                    <div class="d-flex align-items-center gap-1">
                        <?php echo $this->element(
                            'genericElementsBS5/Badges/category',
                            ['category' => $attr['category'] ?? '']
                        ); ?>
                        <?php if (!empty($attr['object_relation'])): ?>
                            <span class="oi-relation-chip"><?= h($attr['object_relation']) ?></span>
                        <?php endif; ?>
                    </div>
                </td>
                <?php endif; ?>

                <?php if (isset($has['type'])): ?>
                <!-- Type -->
                <td>
                    <?php echo $this->element(
                        'genericElementsBS5/Badges/type',
                        ['type' => $attr['type'] ?? '']
                    ); ?>
                </td>
                <?php endif; ?>

                <?php if (isset($has['tags'])): ?>
                <!-- Tags -->
                <td>
                    <?php echo $this->element(
                        'genericElementsBS5/IndexTable/Fields/tag_list',
                        [
                            'row'   => $attr,
                            'field' => [
                                'data_path'       => 'AttributeTag',
                                'add_tag'         => $canTag,
                                'add_tag_url'     => $baseurl . '/attributes/editAttributeTags/%id%',
                                'add_tag_id_path' => 'id',
                                'add_relationship_url' => $baseurl
                                    . '/attributes/editAttributeTagRelationships/%id%',
                            ],
                        ]
                    ); ?>
                </td>
                <?php endif; ?>


                <?php if (isset($has['galaxy'])): ?>
                <!-- Galaxies -->
                <td>
                    <?php echo $this->element(
                        'genericElementsBS5/IndexTable/Fields/galaxy',
                        [
                            'row'   => $attr,
                            'field' => [
                                'data_path'          => 'Galaxy',
                                'add_galaxy'         => $canTag,
                                'add_galaxy_url'     => $baseurl . '/attributes/editAttributeGalaxies/%id%',
                                'add_galaxy_id_path' => 'id',
                                'add_galaxy_relationship_url' => $baseurl
                                    . '/attributes/editAttributeGalaxyRelationships/%id%',
                            ],
                        ]
                    ); ?>
                </td>
                <?php endif; ?>

                <?php if (isset($has['ids'])): ?>
                <!-- IDS (interactive via ids.ctp) -->
                <td class="text-center">
                    <?php echo $this->element(
                        'genericElementsBS5/IndexTable/Fields/ids',
                        [
                            'row'   => $attr,
                            'field' => ['data_path' => 'to_ids', 'readonly' => $readonly],
                        ]
                    ); ?>
                </td>
                <?php endif; ?>

                <?php if (isset($has['correlate'])): ?>
                <!-- Correlate (interactive via correlate.ctp) -->
                <td class="text-center">
                    <?php echo $this->element(
                        'genericElementsBS5/IndexTable/Fields/correlate',
                        [
                            'row'   => $attr,
                            'field' => ['data_path' => 'disable_correlation', 'readonly' => $readonly],
                        ]
                    ); ?>
                </td>
                <?php endif; ?>

                <?php if (isset($has['related'])): ?>
                <!-- Related Events -->
                <td>
                    <?php echo $this->element(
                        'genericElementsBS5/IndexTable/Fields/relatedEvents',
                        [
                            'row'   => $attr,
                            'field' => [],
                        ]
                    ); ?>
                </td>
                <?php endif; ?>

                <?php if (isset($has['feed'])): ?>
                <!-- Feed Hits -->
                <td>
                    <?php echo $this->element(
                        'genericElementsBS5/IndexTable/Fields/feedHits',
                        [
                            'row'   => ['Attribute' => $attr],
                            'field' => [],
                        ]
                    ); ?>
                </td>
                <?php endif; ?>

                <?php if (isset($has['sightings'])): ?>
                <!-- Sightings -->
                <td>
                    <?php echo $this->element(
                        'genericElementsBS5/IndexTable/Fields/sightings',
                        [
                            'row'   => $attr,
                            'field' => [
                                'sightings' => [
                                    'data' => [],
                                    'csv'  => [],
                                ],
                            ],
                        ]
                    ); ?>
                </td>
                <?php endif; ?>

                <?php if (isset($has['analyst'])): ?>
                <!-- Analyst data -->
                <td>
                    <?= $this->element(
                        'genericElementsBS5/IndexTable/Fields/analyst_data_badges',
                        [
                            'row'   => $attr,
                            'field' => [
                                'note_path'         => 'Note',
                                'opinion_path'      => 'Opinion',
                                'relationship_path' => 'Relationship',
                                'uuid_path'         => 'uuid',
                                'object_type'       => 'Attribute',
                            ],
                        ]
                    ) ?>
                </td>
                <?php endif; ?>

                <?php if (isset($has['actions'])): ?>
                <!-- Actions (3-dots dropdown) -->
                <td class="pe-3">
                    <div class="d-inline-flex align-items-center
                                checkbox-actions-wrapper
                                checkbox-index">
                        <?= $this->element('Objects/attribute_actions', [
                            'attr' => $attr,
                            'canEdit' => $canEdit,
                            'enrichmentEnabled' => $enrichmentEnabled,
                            'cortexEnabled' => $cortexEnabled,
                            'showView' => false,
                        ]) ?>
                    </div>
                </td>
                <?php endif; ?>
            </tr>
        <?php endforeach; ?>
        </tbody>
    </table>
</div>
<?php else: ?>
    <p class="text-muted small fst-italic px-3 py-2 mb-0">
        <i class="fas fa-info-circle me-1"></i>
        <?= __('No visible attributes.') ?>
    </p>
<?php endif; ?>
