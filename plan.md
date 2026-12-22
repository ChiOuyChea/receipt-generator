+ PDF Template Builder - Implementation Plan                                                                  
                                                    
Context

The app currently has two hardcoded receipt templates (standard and elderly-friendly). Users want to
customize receipt layouts visually -- dragging elements, changing fonts/colors/sizes, and saving multiple
reusable templates. The existing PDF pipeline (html2canvas -> jsPDF) must be preserved.

Architecture Decision: DOM-Based Builder

Use DOM elements with inline styles (not a canvas library like fabric.js). This keeps compatibility with
the existing html2canvas -> jsPDF pipeline with minimal changes to usePdfGenerator.js. Pointer events
handle freeform drag (not HTML5 DnD API, which is too limited for 2D positioning).

Template Data Model

Each template is a JSON object with:
- Canvas settings: padding, background color, font family
- Elements array: ordered list of positioned elements, each with:
- type: text | data-field | image | shape | separator | product-table | summary-block
- layout: flow (stacks vertically) or absolute (freeform positioned)
- Position/size: x, y, width, height, zIndex
- margin/padding objects
- props: type-specific properties (font, color, alignment, data binding key, columns config, etc.)

Special element types:
- data-field: binds to receipt data (e.g., shopName, customerName, finalTotal)
- product-table: atomic block with configurable columns, header/row styles -- renders all products
dynamically
- summary-block: atomic block showing subtotal/delivery/discount/total with configurable styling

New Files

src/
stores/
    templateStore.js                    # CRUD for custom templates, localStorage persistence

lib/
    templateDefaults.js                 # Standard + elderly as JSON, data binding map
    templateMigration.js                # Schema versioning for future migrations

composables/
    useTemplateBuilder.js               # Selection state, element CRUD, undo/redo
    useTemplateDragDrop.js              # Pointer-event drag for canvas positioning
    useTemplateRenderer.js              # Resolves template JSON + data context

components/
    template-builder/
    TemplateBuilder.vue               # Main full-screen editor view
    BuilderCanvas.vue                 # Editable canvas workspace
    BuilderSidebar.vue                # Element palette + template list
    BuilderPropertiesPanel.vue        # Selected element property editors
    BuilderToolbar.vue                # Name, undo/redo, zoom, save, preview, exit

    elements/
        BuilderElementWrapper.vue       # Selection border, drag, resize handles
        TextElement.vue
        DataFieldElement.vue
        ImageElement.vue
        ShapeElement.vue
        SeparatorElement.vue
        ProductTableElement.vue
        SummaryBlockElement.vue

    panels/
        TextProperties.vue
        PositionProperties.vue
        TableProperties.vue
        SummaryProperties.vue
        ImageProperties.vue
        ShapeProperties.vue

    TemplateRenderer.vue              # Renders template JSON to DOM for PDF capture
    TemplatePreviewDialog.vue         # Live preview with real data

Modified Files

┌────────────────────────────────────────┬──────────────────────────────────────────────────────────────┐
│                  File                  │                            Change                            │
├────────────────────────────────────────┼──────────────────────────────────────────────────────────────┤
│ src/stores/settingsStore.js            │ selectedTemplate accepts custom UUIDs beyond                 │
│                                        │ 'standard'/'elderly'                                         │
├────────────────────────────────────────┼──────────────────────────────────────────────────────────────┤
│ src/components/receipt/ReceiptPage.vue │ Add third rendering branch (TemplateRenderer), builder entry │
│                                        │  button, expanded template selector                          │
├────────────────────────────────────────┼──────────────────────────────────────────────────────────────┤
│ src/composables/usePdfGenerator.js     │ Add custom template path: skip CSS injection, rely on inline │
│                                        │  styles from TemplateRenderer                                │
├────────────────────────────────────────┼──────────────────────────────────────────────────────────────┤
│ src/locales/en.json + km.json          │ Add i18n keys for builder UI                                 │
└────────────────────────────────────────┴──────────────────────────────────────────────────────────────┘

Zero Breaking Changes Strategy

- Built-in templates (ReceiptPreview.vue, ReceiptPreviewElderly.vue) remain unchanged and continue
rendering via existing code paths
- selectedTemplate: 'standard'|'elderly' in existing localStorage data works as before
- Custom templates are a new additive code path -- UUID-based template IDs
- No changes to receiptStore, businessInfoStore, or receipt history structure

Implementation Phases

Phase 1: Foundation (template data model + store + renderer)

- Create templateStore.js with CRUD + localStorage persistence
- Create templateDefaults.js with standard/elderly as JSON + data binding map
- Create TemplateRenderer.vue rendering template JSON with inline styles
- Create useTemplateRenderer.js for data binding resolution
- Add custom template branch in ReceiptPage.vue rendering
- Extend usePdfGenerator.js for custom template PDF capture
- Milestone: Custom templates (JSON) generate correct PDFs

Phase 2: Builder UI shell

- Create TemplateBuilder.vue with three-panel layout
- Create BuilderToolbar.vue, BuilderSidebar.vue, BuilderCanvas.vue, BuilderPropertiesPanel.vue
- Wire view switching from ReceiptPage.vue
- Milestone: Builder opens and displays template elements

Phase 3: Element editing

- Create BuilderElementWrapper.vue with click-to-select, delete
- Create individual element components (text, data-field, image, shape, separator)
- Create property panels (text, position, image, shape)
- Create useTemplateBuilder.js for selection state + element CRUD
- Milestone: Select elements, edit properties, see live changes

Phase 4: Drag-and-drop

- Create useTemplateDragDrop.js with pointer-event drag logic
- Palette-to-canvas: drag element type from sidebar to add
- Canvas repositioning: drag to reorder (flow) or reposition (absolute)
- Resize handles for width/height
- Milestone: Full visual drag-and-drop editing

Phase 5: Composite elements

- ProductTableElement.vue with sample data in builder, real data in PDF
- SummaryBlockElement.vue with configurable rows
- TableProperties.vue and SummaryProperties.vue panels
- Milestone: Product table and summary blocks fully configurable

Phase 6: Polish

- Undo/redo (command pattern)
- Zoom controls
- Template import/export (JSON file)
- Snap-to-grid / alignment guides
- i18n for all builder strings
- Template schema versioning

Verification

1. Existing templates: Generate PDFs with standard and elderly templates -- output must be identical to
before
2. Custom template rendering: Create a custom template via JSON, generate PDF, verify visual match
3. Builder CRUD: Create, edit, duplicate, delete templates -- verify localStorage persistence across page
reloads
4. Drag-and-drop: Add elements from palette, reposition, resize -- verify canvas updates
5. Property editing: Change font/size/color/alignment -- verify live preview and PDF output match
6. Product table: Verify dynamic row rendering with varying product counts
7. Data binding: Verify all bound fields (shop name, totals, etc.) resolve correctly in PDF