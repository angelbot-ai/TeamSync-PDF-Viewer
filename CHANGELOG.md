# Changelog

All notable changes to `teamsync-pdf-viewer` are documented here.

## [2.6.2] — 2027-01-03

### Form Engine, Export Fonts, Rendering & Signature Box Fixes
- **Host Field Persistence Across Document Switches (#32 & #15)**:
  - Fixed `TeamSyncViewer` document-switch synchronization so host-supplied `formFields` and `formData` are immediately re-applied after resetting previous document state, even when the prop array reference stays identical.
  - Updated default `renderPdfFormFields` outside `'static'` mode to `false` when `formFields`, `initialFormFields`, or `ingestPdfFields: 'never'` is configured, and documented AcroForm preservation/flattening on export.
- **Unicode Export Font Pinning & Lazy Loading (#31 & #24)**:
  - Pinned default Noto font CDN URLs to commit `ffebf8c1ee449e544955a7e813c54f9b73848eac`, added an `8s` fetch timeout, added `ExportFontsOption` (`{ fonts, useDefaultFonts }`), and updated `ExportFontResolver` to load candidates lazily and stop at the first matching font (zero CDN fetches when host fonts cover the text).
  - Propagated `formOptions.defaultFontSize` through `WebViewerInstance.getFileDataWithReport()` and `buildPdfBytesWithReport()` as the fallback before `13`.
- **Signature Capture, Sizing & Designer UX (#33, #17, #23, #28, #30, #21)**:
  - Added PNG whitespace trimming (`cropCanvasToContent`), bounding-box measurement (`actualBoundingBoxLeft/Right/Ascent/Descent`), automatic shrink for long names/emails in typed signatures, and dynamic `viewBox` SVG sizing inside `FormSignatureModal`.
  - Unified height-proportional signature rendering across Designer, Fill, and Signed modes in `FormFieldLayer`, capped tag typography/collision positioning, and added `formOptions.signatureCaption?: 'show' | 'hide' | 'auto'`.
  - Enabled drag-moving existing fields in `Forms` mode even when a creation tool (`stickyFieldTools`) is active; made `borderColorFromRole: true` override legacy grey borders; preserved `undefined` default `borderWidth` in `FormFieldEditorModal` with `1px–5px` choices.
  - Enforced `tabs` / `annotationTools` / `disabledTools` inside `UI.setActiveTab()` and `UI.setToolMode()`, wired unused theme CSS variables (`--tspdf-surface-bg`, `--tspdf-input-bg`, `--tspdf-input-color`, `--tspdf-radius`, `--tspdf-danger`) and remaining `labels.*` strings, and added `document.visibilitychange` canvas recovery in `PageRenderer`.

## [2.6.1] — 2027-01-03

### Security Hardening & Dependency Fixes
- **Dependency Vulnerability Resolution**:
  - Resolved `semver` moderate ReDoS vulnerability (`GHSA-rfgr-cjwv-66j6`) via `npm audit fix` and updated minor/patch packages (`lucide-react`, `@vitejs/plugin-react`, `vite`, `vitest`, `jsdom`, `oxlint`, `@arethetypeswrong/cli`, `@types/node`, `@types/react`) with `npm audit` passing at `0` vulnerabilities.
- **URL, Image & Demo Bootstrap Hardening**:
  - Updated `sanitizeLinkUrl()` and exported `sanitizeImageUrl()` in [src/utils/linkUtils.ts](src/utils/linkUtils.ts) to strip ASCII control characters and embedded whitespace before scheme validation, blocking control-character `java\tscript:` bypasses, and applied them to `DocumentViewer.handleLinkClick()`, `AboutModal`, `PageRenderer`, `FormFieldLayer`, and `main.tsx` (`?file=` / `?doc=` query parameters).
  - Replaced `.innerHTML` usage in [src/demo/main.tsx](src/demo/main.tsx) with DOM `textContent` node creation, rejected unsafe schemes in [public/webviewer.js](public/webviewer.js) `options.path`, and rejected `INIT` messages from opaque `'null'` origins unless explicitly allowed in `allowedOrigins`.
- **Edge Converter SSRF & Response Hardening**:
  - Hardened `isSafeTargetUrl()` in [api/convert.ts](api/convert.ts) to strip trailing FQDN dots (e.g. `localhost.`), block reserved/multicast IPv4 and IPv6 ranges accurately without false-blocking public domains starting with `fc`/`fd`, sanitize `Content-Disposition` filenames, and whitelist allowed `POST` conversion fields.
- **HTTP Security Headers & Lint Compliance**:
  - Added `Content-Security-Policy`, `X-Frame-Options: SAMEORIGIN`, and `Cross-Origin-Opener-Policy: same-origin` in [vercel.json](vercel.json).
  - Resolved all new `oxlint@1.100.0` React Compiler and `no-control-regex` warnings (`0` warnings, `0` errors).

## [2.6.0] — 2026-12-16

### Form Engine, Export Integrity & Customizability Release

#### PDF Export & AcroForm Handling
- **Full Field Editing & Export Alignment (`buildPdfBytes`, `buildPdfBytesWithReport`, `getFileDataWithReport`)**:
  - Updated `buildPdfBytes()` to read and export field values using consistent key lookup (`field.id` vs `field.name`), normalize date/time formats, export digital signature appearances and radio/checkbox/dropdown states reliably, and report non-fatal warnings and field renames via `buildPdfBytesWithReport()` and `getFileDataWithReport()`.
  - Added Unicode/custom font embedding support via `exportFonts` (`ExportFontConfig`) with graceful fallback when standard fonts encounter unsupported glyphs.
  - Applied explicit `formMode === 'readonly'` enforcement so read-only fields cannot be edited in the UI, form filler, or programmatic form actions.
- **Ingestion & Lifecycle Controls (`ingestPdfFields`, `renderPdfFormFields`, `whenReady`)**:
  - Added `ingestPdfFields` and `renderPdfFormFields` options to control whether existing PDF AcroForm fields are ingested into `FormManager` or rendered in the interactive overlay.
  - Added `FormManager.whenReady()` and `formFieldsReady` / `fieldsRenamed` / `lockedFieldClicked` viewer events, plus `FormManager.exportPdf()` with host filename and flattening support.

#### Annotations, Rendering & UI Polish
- **Annotation & Viewport Fixes**:
  - Fixed rotated page pointer coordinate transforms and `PageRenderer` redraw/sharpness behavior.
  - Updated `AnnotationManager` XFDF/undo state synchronization, selection outlines, and text selection/copy shortcuts.
  - Preserved thumbnail scroll/lazy rendering stability in `LeftSidebar`, modal portal mounting via `ViewerModalPortal`, and full-screen/responsive toolbar sizing in `Header`, `DocumentViewer`, `FormsToolbar`, `FormFillerActions`, and `FormFieldLayer`.

#### Theming, i18n & Host Customization
- **Configurable UI Surfaces (`tabs`, `annotationTools`, `formTools`, `headerButtons`)**:
  - Added `tabs`, `annotationTools`, `formTools`, `headerButtons`, and runtime APIs (`UI.setVisibleTabs()`, `UI.disableTools()`, `UI.enableTools()`, `UI.setTheme()`).
  - Added `ViewerTheme`, `ViewerColorScheme` (`light`, `dark`, `auto`), built-in English (`DEFAULT_LABELS_EN`) and Hindi (`DEFAULT_LABELS_HI`) label sets (`locale`, `labels`), and custom component slot overrides (`components`).
- **Code Quality & Packaging**:
  - Converted `createWebViewer` to a pure TypeScript module ([createWebViewer.ts](src/core/createWebViewer.ts)) and resolved all `oxlint` warnings and React Compiler lint rules (`0` warnings, `0` errors).

## [2.5.0] — 2026-12-09

### Static Form Mode (`formMode`)
- **New option `formMode: 'interactive' | 'static'`** on `TeamSyncViewer` / `WebViewerOptions` (type `FormMode` is exported). The default, `'interactive'`, behaves exactly as before.
- **`'static'` shows a filled form as the page draws it**, for finished documents such as an approved record:
  - No AcroForm ingestion: the viewer does not read the PDF's fields.
  - No field overlay (the HTML boxes drawn over each field), including fields the host passes through `formFields`, `initialFormFields` or `formManager`; those stay in the `FormManager`, only undrawn.
  - No form filler bar ("Export JSON" / "Download filled PDF"), no Forms tab (it is hidden, and `UI.setActiveTab('Forms')` and `initialTab: 'Forms'` are refused, as with `permissions.canCreateForms: false`), no signature index flags, and nothing can be filled (the FormManager is set read-only, as with `readOnly`).
  - An export (download, print, `getFileData()`) writes no form fields, whatever the FormManager holds.
  - The page render is unchanged: pdf.js's default annotation mode paints each widget's own appearance stream (`/AP`) on the canvas, so filled fields that carry one show their value. A field with a value but no `/AP`, in a PDF with `NeedAppearances` false, shows empty. Values drawn this way are not in the text layer (not selectable or searchable).
  - Annotations, search, zoom, print, download and the signature tool are not affected.
  - Switching `'static'` → `'interactive'` while a document is open reads its fields then (once); when the same change also asks for another document, only that new document is read.
- **Fix**: `initialTab` naming a tab the viewer does not allow (Forms without `canCreateForms`, for example under `readOnly`; Annotate without `canAddAnnotations`) no longer flips the tab back and forth forever; the viewer stays on View.
- **Tests**: Vitest component tests (`StaticForms.test.tsx`), and real pdf.js tests (`staticFormAppearance.test.ts`) on a PDF built like an approved record (values with appearance streams, `NeedAppearances` false, read-only fields) proving the default render paints the field's value and that a field without `/AP` is not painted.

## [2.4.1] — 2026-12-06

### Sealed Signatures Are Not Fields to Sign
- **A signature field that already holds a signature is no longer offered as a field to fill.** pdf.js clears every signature field's value before it reaches the viewer, so a sealed PDF (for example one whose seal is an invisible signature field) showed the seal in Form Mode as a signature still to sign ("1 due", "0/1 completed", click to sign).
  - AcroForm ingestion now asks pdf.js `getSignatures()` (only when the PDF has a signature field) and drops each signed field from the form. A form field is dropped when it is the signed field itself (same object), or when it has the signed field's full name as pdf.js resolves it from that object (a field whose widgets are separate objects). The viewer never compares partial names, so another field that only shares one stays offered.
  - A PDF whose only field is its seal shows no form at all; empty signature fields beside a seal are still offered. The seal's own appearance is drawn by the page as before.
  - This marks a field as filled, not its signature as valid; the viewer shows no "verified" state for it.
  - With a pdf.js build that lacks `getSignatures()`, or when the call fails, behaviour is as before.
- **Tests**: real pdf.js (`pdfjs-dist` 6.5.438; 6.3.289 also checked) on sealed PDF fixtures (`src/forms/fixtures`, throwaway self-signed test certificate), unit tests for the matching rules, and a standalone Playwright script (`e2e/sealed-signature.e2e.mjs`).

## [2.4.0] — 2026-12-06

### Click-to-Place Signature Tool
- **`UI.setToolMode('signature')` now works** (it, and the "Fill and Sign" tab, previously set the tool but nothing handled the click while the page overlay swallowed pointer events):
  - Clicking a page opens the existing signature capture dialog (electronic only: draw, type or upload; an adopted session signature can be reused, a fresh draw is always possible).
  - On save, exactly one `signature` annotation is committed through the normal annotation path (`annotationChanged` `add`): `imageUrl` (PNG data URL), 1-based `pageIndex`, `signer` (current user, when known) and `timestamp`. It is centred on the click, fitted into 180x60 PDF points keeping the image aspect ratio, clamped inside the page, and honours view rotation (clamped against the unrotated page). Whatever the dialog returns (WebP upload, SVG typed fallback) is re-encoded to a PNG data URL before it is committed; `signer` is the name typed in the dialog, else the session user.
  - The tool then returns to `select` so the placed signature can be moved (signatures are not resizable). Cancel closes the dialog and keeps the tool armed.
  - Primary button only, and the press must start on the same page. Disarming the tool (`setToolMode('select')`) closes the dialog. Blocked when `permissions.canAddAnnotations === false` or the annotation manager is read-only. Works without the Fill and Sign tab (host drives it purely via `setToolMode('signature')`).
  - `annotationManager.exportAnnotations({ annotList: [ann] })` carries `rect="llx,lly,urx,ury"` in PDF user space (page written as `pageIndex - 1`), as host placement code (e.g. TeamSync's `nativeSignaturePlacement`) expects.
- **Hardening**: the annotation context menu no longer throws if its annotation is deleted while it is open.
- **Tests**: Vitest component/unit tests plus a standalone Playwright real-browser script (`e2e/signature-placement.e2e.mjs`, run against the dev app with `?e2e=1`).

## [2.3.1] — 2026-12-04

### Security Hardening & Dependency Upgrades
- **Inert DOM-Based XFDF Parsing (CodeQL `js/html-constructed-from-input`)**:
  - Replaced template-string XML wrapping in `parseXfdf()` and `parseXfdfFormFields()` with a shared `parseXfdfDocument()` helper and linear-time `splitTopLevelXmlElements()` scanner.
  - Parses XFDF documents and concatenated sibling fragments directly via `DOMParser(..., 'application/xml')` and assembles them with `document.implementation.createDocument` and `importNode`, eliminating HTML/XML string interpolation from library input while preserving DTD/ENTITY rejection.
- **Dependency Upgrades**:
  - Upgraded `pdfjs-dist` (`6.5.438`) bringing range/stream teardown fixes, concurrent Wasm worker image decoding fixes, and lower memory usage on large images.
  - Upgraded `lucide-react` (`1.80.0`), `vite` (`8.3.8`), `vitest` (`5.1.1`), `@vitejs/plugin-react` (`6.3.0`), `oxlint` (`1.95.0`), `jsdom` (`31.0.1`), `@types/node`, and `@types/react`.

## [2.2.7] — 2026-11-08

### Range Transport Resilience, Probing Improvements & Worker Exports (Items 9–11)
- **Automatic Range Read Retry & Load Error Propagation (Item 9)**:
  - `FetchRangeTransport.requestDataRange()` now retries a failed range read once on network errors, expired presigned URL 403s, or 5xx server responses.
  - If the retry also fails, it terminates in-flight fetches and raises an error carrying the HTTP `status` code (`ResponseException`), invoking `onDocumentLoadError` so host applications can automatically refresh signed URLs via `onUrlRefresh` and retry without hanging indefinitely.
- **Strict HTTP 200 Range Validation (Item 10)**:
  - `FetchRangeTransport.requestDataRange()` now strictly accepts HTTP 200 OK only for `begin === 0` where `byteLength === length`.
  - Servers ignoring the `Range` header on subsequent chunk reads (or returning whole files at non-zero offsets) are rejected and failed gracefully, preventing silent document corruption.
- **Immediate Probe Abort on Missing Content-Range (Item 11)**:
  - `prepareDocumentLoading()` immediately cancels the response stream and aborts the probe fetch if the server returns 206 without an exposed or parseable `Content-Range` header (or returns unexpected non-200/206 status).
  - Prevents downloading unwanted probe payload data before falling back to the standard URL loader.
- **Public Export of Worker Utilities and Types**:
  - Exported `createPdfWorker`, `getSharedPdfWorker`, `destroySharedPdfWorker`, and `type PDFWorker` from the main SDK entry point (`teamsync-pdf-viewer`).
  - Enables host applications to pre-warm and share a single PDF worker across multiple viewers and comparison modes.
  - Also exported `FetchRangeTransport`, `prepareDocumentLoading`, and related transport types.

### Direct HTTP Range Transport & Zero-Drain Document Open (Item 7)
- **Direct Chunk 0 Probe (`Range: bytes=0-524287`)**:
  - Implemented `prepareDocumentLoading()` and `FetchRangeTransport` extending PDF.js `PDFDataRangeTransport`.
  - Probes chunk 0 directly using an explicit HTTP Range request (`bytes=0-${rangeChunkSize - 1}`), completely bypassing the initial unconstrained full-file HTTP 200 GET.
  - Parses total file length directly from the HTTP 206 `Content-Range` response header (`bytes 0-524287/22904441`).
- **Elimination of HTTP/2 Connection Drain Latency**:
  - Eliminates the ~300–400 ms connection drain where bytes already in flight from an aborted HTTP 200 stream queued ahead of chunk 0 on shared HTTP/2 multiplexed connections.
  - Zero cancelled requests in browser HAR logs; all requests on `/storage-proxy/` are purely HTTP 206 Range responses from the first millisecond.
- **Dynamic Fetch-Backed Range Service**:
  - Subclasses `PDFDataRangeTransport` to serve PDF.js internal `requestDataRange(begin, end)` calls via native `fetch()`.
  - Forwards host `httpHeaders` and `withCredentials: 'include'` on every chunk request.
  - Supports non-range servers and small files: if the initial probe returns HTTP 200 OK, the document opens directly from the in-memory buffer with zero additional network requests.
  - Cancellation-safe: aborts active probe and chunk fetches immediately upon document unmount or navigation.
- **Integrated Load Telemetry**:
  - Emits accurate range request counts (chunk 0 as request #1, followed by incremental range reads) and byte progression through `onLoadProgress` and `onFirstPageRendered`.

## [2.2.5] — 2026-11-08

### High-DPI Rendering & Subpixel Sharpness
- **LCD Subpixel Text Antialiasing (`alpha: false`)**:
  - Initialized both offscreen scratch canvas and destination display canvas 2D contexts with `{ alpha: false }`.
  - Enables native OS LCD subpixel font rendering (Quartz subpixel on macOS, ClearType on Windows, FreeType LCD on Linux), eliminating blurry or faint text on transparent canvas backing stores.
  - Automatically initializes backing store to `#ffffff` to guarantee pristine white page backgrounds without rendering artifacts.
- **High-DPI Supersampling & Device Pixel Ratio Support**:
  - Expanded `outputScale` calculation to dynamically support displays up to 3x (`Math.min(Math.max(rawDpr, 1.5), 3)`).
  - Provides at least 1.5x supersampling on standard 1x (1080p) monitors to eliminate aliasing and jagged edges on small font sizes (8–12pt).
  - Renders 1:1 physical pixel matching on 2x Retina and high-density 3x displays.
- **Hardware Canvas Limits Expansion**:
  - Corrected `isMobileOrTablet()` user agent detection so desktop Safari on macOS is no longer falsely classified as a mobile device with constrained canvas limits.
  - Increased desktop `MAX_CANVAS_DIM` from 4096 to 8192 px and `MAX_CANVAS_PIXELS` from 8.4 Megapixels to 33.55 Megapixels (`2**25`, matching the PDF.js standard).
  - Preserves full vector rasterization resolution without artificial downscaling or blur up to 400% zoom on Retina displays and for large-format engineering schematics.
- **High-Quality Canvas Resampling**:
  - Configured `imageSmoothingEnabled = true` and `imageSmoothingQuality = 'high'` on all canvas transfer contexts.
  - Explicitly set `imageRendering: 'auto'` on canvas DOM elements to guarantee bilinear/bicubic filtering during viewport zoom transitions.

## [2.2.4] — 2026-11-08

### Performance & AcroForm Ingestion Optimizations (Item 8)
- **Non-Blocking Document Loaded Event**:
  - `bus.emit('documentLoaded')` and `latest.current.onDocumentLoaded` are emitted immediately upon document readiness without blocking on AcroForm field extraction.
  - Host applications receive the document loaded event instantly (~1.3s on large linearized PDFs), enabling instant annotation import, citation highlighting, and dismissal of loading overlays.
- **Cheap /AcroForm Catalog Inspection (`doc.getFieldObjects()`)**:
  - `extractAcroFormFields()` now queries `doc.getFieldObjects()` upfront. If the catalog lacks an `/AcroForm` entry (`null` or empty), extraction completes in 1 ms with 0 page reads and 0 range requests.
  - Eliminates full-document page-by-page annotation walks (e.g. 43 sequential HTTP 206 chunk reads across 256 pages on non-form documents).
- **Candidate-Only Viewport-Outward Idle Slicing**:
  - When form fields exist, candidate pages are identified directly from `getFieldObjects()` widget references. Only pages actually containing widgets are inspected; all other pages are skipped completely.
  - Candidate pages are scanned in idle slices (using `requestIdleCallback`) sorted outward from the active viewport (`viewportPage`), prioritizing visible form fields while preventing main-thread or network contention.
- **Cancellation & Document Lifecycle Guards**:
  - Ingestion processes observe document lifecycle and abort immediately if the document changes or unmounts before background scanning completes.

## [2.2.3] — 2026-11-08

### Performance & Loading Optimizations
- **Lazy Page-Dimension Scanning**:
  - Deferred scanning page dimensions for pages 2 through $N$ until after Page 1 has completed its first canvas paint (`onFirstPageRendered`).
  - Replaced eager 25-page parallel Promise batches with background idle slices (6 pages per slice via `requestIdleCallback`) to eliminate network contention on document open.
  - Applied slice-level scroll offset compensation (`delta = newTop - oldTop`) in continuous mode to prevent layout jumps when non-uniform pages are measured.
- **Viewport-Gated Text & Link Extraction**:
  - `fetchText()` and `fetchNativeLinks()` now run only for pages currently in view (`isInViewport`) or that have previously rendered.
  - Off-screen virtualization buffer rows no longer issue concurrent network requests for text content, fonts, and annotation dictionaries on mount.
  - Extracted text and links are cached in component state, eliminating redundant network reads when scrolling back into view.
- **Shared PDF.js Worker Lifecycle & Pre-Warming**:
  - Added support for passing an explicit `worker?: pdfjsLib.PDFWorker` instance to `<TeamSyncViewer>`, `<DocumentViewer>`, and `createWebViewer()`.
  - Added `createPdfWorker()`, `getSharedPdfWorker()`, and `destroySharedPdfWorker()` helpers in `src/core/pdfAssets.ts` for host idle warm-up.
  - Reused a persistent shared worker singleton when none is passed, eliminating the 1.2 MB worker script re-evaluation overhead on every document load, retry, or split pane.
  - Added self-healing recovery that automatically instantiates a fresh worker if `worker.destroyed` is detected.
- **Single-Pass Initial Fit Scale**:
  - Pre-calculates target `fit-width` and `fit-page` scale as soon as Page 1 dimensions and container width are retrieved in `loadPdf`.
  - Page 1 paints directly at the fitted scale on its initial canvas render, eliminating double-rendering and scale flicker.
- **Optimized HTTP/2 Network Defaults**:
  - Defaulted `disableStream: true` in `resolveNetworkParams()`, aborting full-file HTTP 200 download streams after headers to prioritize HTTP 206 range reads for Page 1.
  - Defaulted `rangeChunkSize: 524288` (512 KiB) to minimize round-trip overhead on high-latency links. Explicit host props continue to override defaults.
- **Load Telemetry Reporting**:
  - Added `LoadProgressInfo` interface reporting `{ bytesLoaded, totalBytes, rangeRequests }`.
  - Hooked `loadingTask.onProgress` to emit progress telemetry through `onLoadProgress` and the event bus (`loadProgress`).
  - Included telemetry payload in `onFirstPageRendered` and `firstPageRendered` event to measure first-page render performance.

## [2.2.2] — 2026-11-05

### Added & Enhanced
- **AcroForm In-Place Updates & Round-Trip Export (F1)**:
  - Form fields already present in a PDF are updated in-place during export via `form.getFields()` rather than failing with `FieldAlreadyExistsError` or skipping value updates.
- **Interactive Radio Group Export (F2)**:
  - Radio options are exported into native interactive PDF radio groups using `form.createRadioGroup()` with calculated bounding boxes, Helvetica text labels, and selection state.
- **Hierarchical Checklist Export (F3)**:
  - Multi-select checklist fields export with standardized hierarchical naming (`fieldName.OptionName`) and drawn text labels.
- **Clean Signature Page Stream & Flatten Option (F4, F5)**:
  - Unsigned signature placeholders no longer burn permanent ink artifacts onto the PDF content stream unless `flatten: true` is explicitly configured in `getFileData()`.
  - Added `field.readOnly` checkbox in `FormFieldEditorModal` locking fields against modification, and enforced `enableReadOnly()` on AcroForms.
  - Added `{ flatten?: boolean }` export option to flatten interactive fields into static page content when desired.
- **Duplicate Field Key Collision Prevention (F6)**:
  - Added duplicate name detection banner in the field configuration modal and deterministic suffix naming (`name_1`, `name_2`) during export to prevent collisions.
- **Electronic vs Digital Signature Clarification (F7, F10)**:
  - Electronic signatures are explicitly labeled `"Signed electronically by ..."` without misrepresenting visual signatures as digital certificates.
  - Removed misleading pseudo-random hex strings; digital certificate signatures now show genuine status indicators.
  - Strict signature value validation rejecting raw strings (e.g. `[object Object]` or `hello`) while accepting structured signature objects and Base64 images.
- **Manager-Level Role Locking & Security (F8)**:
  - `FormManager` enforces role assignment and read-only checks on `setValue()` and `setValues()`, blocking unauthorized edits unless `{ force: true }` is passed.
- **Proportional Option Font Scaling (F9)**:
  - Replaced rigid 10px minimum clamp on radio and checklist options with proportional scaling down to 7px, eliminating overflow clipping and scrollbars on zoom-out.
- **Aligned Validation & Unassigned Role Policies (F11)**:
  - Configurable `unassignedFieldsRole` (`'all' | 'none' | roleId`) ensuring completion counters and `validate()` agree. Validation errors now include role names (e.g., `(Buyer)`).
- **Native AcroForm & XFDF Form Ingestion (F12, F13)**:
  - Introduced `extractAcroFormFields` to detect and parse existing PDF `Widget` annotations into interactive form field models.
  - Introduced `parseXfdfFormFields` to parse XFDF `<widget>` and `<field>` tags directly into `FormManager` without creating dead grey outline annotations.
- **Form Role Metadata (F14)**:
  - Added `partyType` (`'signer' | 'viewer' | 'notary'`), `signingOrder`, and custom `metadata` to `FormRole`.
- **Programmatic Tab Navigation & Granular Events (F15, F18)**:
  - Added `instance.UI.setActiveTab(tab)` and `instance.UI.getActiveTab()` with `tabChanged` event emission.
  - Added granular event hooks: `fieldValueChanged`, `signatureApplied`, `signatureCleared`, `fieldAdded`, `fieldRemoved`, `fieldUpdated`.
- **Role Field Highlighting (F16)**:
  - Added `instance.highlightRoleFields(roleId)` with accent glow across matching fields.
- **Adopted Signature Caching & 1-Click Sign All (F17)**:
  - Added session-level adopted signature persistence with 1-click application across all pending signature fields for the active role.
- **Prop Synchronization & Undo Isolation (F19)**:
  - Props passed to `<TeamSyncViewer>` (`formFields`, `formData`) synchronize cleanly without resetting state or polluting undo history stacks.
- **Dynamic Schema Versioning (F20)**:
  - Exported field templates now dynamically reflect library version `2.2.2`.

### Security
- **Cryptographically Secure Identifier Generation**: Replaced pseudo-random number generator routines with cryptographically secure random values (`crypto.randomUUID()` and `crypto.getRandomValues()`) across fallback blob URLs, manual redactions, and form roles, resolving CodeQL alert CWE-338.
- **Vulnerability Patches & Dependency Updates**:
  - Upgraded `vite` to `^8.3.5` resolving launch-editor command execution and filesystem bypass advisories.
  - Upgraded `vitest` to `^5.0.5` (resolving to `5.1.0`) fixing `@vitest/mocker` code injection and path traversal advisories.
  - Upgraded `vite-plugin-dts` to `^5.1.2` resolving `minimatch` glob amplification denial-of-service advisory.
  - Upgraded `undici` to `^8.12.3` resolving cache poisoning, TLS options dropping, and DoS advisories.
  - Upgraded `fast-uri` to `^3.1.9` and `source-map-js` to `^1.2.2`.
  - Achieved clean `npm audit` with 0 reported vulnerabilities.

## [2.2.0] — 2026-10-20

### Added
- **Network Authentication Headers**: Added `httpHeaders` and `customHeaders` options to `WebViewerOptions` and `loadDocument(url, options)` allowing authenticated document requests with session tokens and custom HTTP headers.
- **Progressive Streaming Controls**: Added `rangeChunkSize`, `disableStream`, `disableAutoFetch`, and `disableRange` options to control document downloading behavior and prevent background bandwidth consumption.
- **Cross-Environment Compatibility**: Enhanced `createBlobUrl` fallback for environments lacking native `URL.createObjectURL(blob)` support (e.g. Node 22 / jsdom).

## [2.0.0] — 2026-09-26

### Added
- **Multi-Role Form Templates & Host Application User Context**:
  - **Decoupled Form Roles from User Identity**: Form templates assign fields to abstract roles (`FormRole`) such as `applicant`, `tenant`, `landlord`, or `reviewer`.
  - **Host Application Current User Integration**: Applications pass the logged-in user profile (`ViewerUser`) containing `id`, `name`, `email`, and `role`. Setting a user automatically activates their role in the form session without hardcoding user IDs into templates.
  - **Audit-Grade Signature Capture**: Electronic and digital signatures adopted in the viewer automatically bind the active signer's name, email, role, and cryptographic SHA-256 seal.
- **Signature Sticky / Index Flags**:
  - **Side-Docked Visual Flags**: Sticky index flags positioned along the right edge of the viewport indicate pending signatures assigned to the current user's role.
  - **Cross-Page Accessibility**: Flags are visible even when viewing page 1 while signature fields reside on page 2 or later, giving users immediate visibility into required actions.
  - **1-Click Jump & Sign**: Clicking a sticky flag smoothly scrolls the document directly to the target signature field and activates signature capture.
  - **Filtered by Active Role**: Only flags relevant to the current user's role are displayed, preventing clutter and cross-user confusion.
- **Form SDK & Programmatic Feature Control**:
  - **SDK Methods on `WebViewerInstance`**:
    - `getFormRoles()`, `setFormRoles()`, `addFormRole()`, `updateFormRole()`, `removeFormRole()`
    - `getCurrentRole()`, `setCurrentRole()`
    - `getCurrentUser()`, `setCurrentUser()`
    - `getFormFields()`, `setFormFields()`, `getFormData()`, `setFormData()`, `clearFormData()`
    - `validateForm(roleId?)`, `nextFormField(roleId?)`, `previousFormField(roleId?)`
    - `getFormOptions()`, `setFormOptions()`
  - **Granular Feature Visibility Controls (`FormFeatureOptions`)**:
    - `allowRoleSwitching`: Lock users to their assigned role or allow role switching in filler mode.
    - `showRoleSelector`: Toggle visibility of the role selector dropdown in the toolbar.
    - `otherRoleFieldsMode`: Configure how fields assigned to other roles are rendered (`'interactive'`, `'view-only'`, or `'hidden'`).
    - `showSignatureFlags`: Toggle sticky index flags on or off.
    - `showFlowNavigation`, `showValidation`, `showReset`, `showExport`, `hideToolbar`: Fine-grained visibility toggles for the filler toolbar.

### Breaking Changes
- **Standardized on Roles**: Removed legacy assignee terminology and aliases (`FormAssignee`, `assigneeId`, `setUser`, `setAssignees`, `actualUser`, etc.) across all models, types, and components in favor of `FormRole`, `FormField.roleId`, and `currentUser`.

## [1.9.0] — 2026-09-25

### Added
- **Interactive PDF Forms Builder ("Forms" Tab)**:
  - Added a dedicated 3rd navigation tab ("Forms") alongside "View" and "Annotate" for designing interactive forms directly over loaded PDF documents.
  - **Comprehensive Form Field Controls**:
    - **Textbox**: Single-line text input for short answers, names, codes, emails.
    - **Text Area**: Multi-line expandable text area for comments, descriptions, notes.
    - **Date and Time Picker**: Calendar and clock selector supporting `date`, `time`, or `datetime` format modes.
    - **Check List**: Multi-item checklist allowing authors to configure selectable items and respondents to check/uncheck choices independently (plus single-checkbox mode).
    - **Dropdown**: Single-select dropdown list with customizable choices.
    - **Radio Group**: Mutually exclusive single-choice options.
  - **Visual Form Field Canvas Layer**:
    - Drag-to-create bounding box with live visual preview.
    - Click-to-select with 8 interactive resize handles (`nw`, `n`, `ne`, `e`, `se`, `s`, `sw`, `w`) and drag-to-move repositioning.
    - Floating field action bar with quick properties edit, duplicate, and delete actions.
    - Keyboard delete support (`Delete` / `Backspace`).
  - **Field Properties Editor**:
    - Modal dialog to configure field key name, display label, placeholder text, mandatory/required toggle (`*`), date format, default value, and item options management (add, edit, remove, reorder).
  - **Forms Toolbar**:
    - Undo and Redo buttons for form layout modifications.
    - One-click tool selection for Textbox, Text Area, Date & Time, Check List, Dropdown, and Radio Group.
    - Form schema management: Export Schema (JSON), Import Schema (JSON), Clear All Fields, and quick toggle to test in View mode.

- **Interactive Form Filler (View Tab)**:
  - Form fields render directly on top of the PDF pages at their exact unscaled PDF coordinates, zooming and rotating with the canvas.
  - Live interactive HTML inputs embedded directly over pages for single-line text, multi-line textareas, date-time pickers, checklist checkboxes, dropdowns, and radio groups.
  - Real-time two-way data binding to central `FormManager` state.
  - **Form Filler Actions Bar**: Utility header displayed in View mode showing completion progress, required field count, form validation with feedback, JSON data export, and form reset.

- **Role & Permissions Architecture**:
  - Added `canCreateForms?: boolean` (default: `true`) to `SDKPermissions` controlling access to the Forms builder tab. When set to `false`, the Forms tab is omitted and users are restricted to View/Annotate.
  - Added `canFillForms?: boolean` (default: `true`) to `SDKPermissions` controlling whether fields in View mode can be edited or remain read-only.
  - Automatic normalization to View tab if a restricted user attempts to switch to Forms tab.

- **Native PDF AcroForm Baking & Export**:
  - Integrated with `pdf-lib` to bake interactive form fields into native PDF AcroForms upon export (`createTextField`, `createCheckBox`, `createDropdown`, multiline text areas, and checklist items) preserving user-filled values.
  - Exported public SDK methods on `WebViewerInstance`: `getFormFields()`, `setFormFields()`, `getFormData()`, `setFormData()`, `clearFormData()`, `validateForm()`, and `exportFormData()`.
  - Exported `FormManager` and all related form types from the top-level package.

### Security
- **SSRF Prevention & Edge Converter Hardening**: Added strict content-type validation and upstream error sanitization to the edge conversion function.
- **Protocol Sanitization for PDF Links**: Enforced URI sanitization rejecting `javascript:`, `vbscript:`, and `data:` schemes.
- **Diff Engine Memory Bounds**: Added bounded edit distance to Myers diff to prevent memory exhaustion on divergent pages.

## [1.8.1] — 2026-09-19

### Added
- **Document Comparison UX Enhancements**:
  - **Interactive Draggable Separator**: Introduced a movable vertical split separator between documents with real-time percentage split adjustment and smooth cursor dragging.
  - **Optimal 90% Container Auto-Fit**: Implemented proportional viewport scaling that fits comparison documents to 90% of their split container window width, ensuring readable document layout with comfortable breathing room around margins.
  - **Split Viewport Zoom & Pan Controls**: Added visible zoom in/out, fit to width, fit to page, and pan tool controls directly inside the comparison toolbar header for each split pane.
  - **Comparison Demo Shortcut**: Added a one-click "Compare PDF" sample button to the demo top bar and URL query parameter support (`?compare=true`) for direct deep linking.
- **Dynamic Office Conversion Credentials**:
  - Client and server support for per-request converter credentials via `x-gotenberg-endpoint` and `x-gotenberg-token` headers, enabling multi-tenant and customer-provided conversion backends.

### Security
- **SSRF Prevention & Loopback Defense**: Strict validation of remote conversion URLs in `/api/convert`, blocking loopback (`127.0.0.0/8`, `::1`), link-local (`169.254.0.0/16`, `fe80::/10`), private RFC1918 subnets (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), unique local IPv6 (`fc00::/7`), and major cloud provider metadata endpoints (AWS, Azure, GCP, Oracle Cloud).
- **SSRF Redirect Traversal Defense**: Enforced `{ redirect: 'manual' }` on upstream remote file retrieval in edge functions, terminating HTTP 3xx redirect attempts with HTTP 400 Bad Request to prevent redirect-based SSRF circumvention.
- **Microservice Boundary Limits**: Enforced strict 100MB download caps, 60s request timeout abort controllers, and validated content types to mitigate denial-of-service and memory exhaustion attacks.
- **Server Error Sanitization**: Sanitized edge conversion error responses returned to clients, ensuring low-level LibreOffice/Gotenberg stack traces and server-side errors are captured only in internal server logs.
- **Cross-Window PostMessage Restriction**: Replaced wildcard `*` target origin in iframe communication bridges with caller origin verification or explicit `trustedOrigins` configuration.
- **Safe Regular Expression & ReDoS Mitigation**: Bounded regex evaluation length and introduced defensive execution caps in document search and redaction utilities to prevent catastrophic regex backtracking.
- **PDF Link URI Protocol Sanitization**: Added strict protocol validation to embedded PDF links and annotation actions, rejecting malicious URI schemes (`javascript:`, `vbscript:`, `data:`) before execution.
- **Production Deployment Security Headers**: Added `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy` to production edge deployments in `vercel.json`.
- **Security Policy**: Added repository `SECURITY.md` establishing supported versions and responsible vulnerability disclosure workflows.

### Fixed
- **TypeScript Declaration Emission**: Configured `outDir: 'dist/src'` in `vite.config.ts` to ensure clean TypeScript `.d.ts` declaration generation conforming with `publint` and package exports.

## [1.8.0] — 2026-09-17

### Added
- **Native Microsoft Office Document Viewing**:
  - View Microsoft Word (`.docx`, `.doc`), Excel (`.xlsx`, `.xls`), and PowerPoint (`.pptx`, `.ppt`) documents natively inside `<TeamSyncViewer>`.
  - Transparent document type detection via magic byte signatures and file extension inspection (`officeDetector.ts`).
  - Animated conversion loading overlay (`OfficeLoadingOverlay.tsx`) with real-time status indication.
  - Local drag-and-drop and toolbar file picker conversion fallback.
- **Enterprise Hybrid Office Architecture**:
  - **Edge CDN Pre-Conversion & Caching**: Fast 200–400ms cached vector PDF delivery via `/api/convert?file=...` with zero server CPU load on repeat views.
  - **Client-Side On-The-Fly Fallback**: Multipart form upload proxy for local user file drops and selection via `POST /api/convert`.
  - **Zero Leaked Secrets**: Gotenberg credentials injected server-side; client bundles never expose backend credentials.
- **Host SDK Office Module**:
  - Exported `useOfficeDocument` React hook for host applications to manage loading, pre-conversion, and error states before mounting the viewer.
  - Exported `preloadOfficeDocument(fileOrUrl, config, fileName)` async helper for routers, loaders, and prefetching.
  - Exported `officeConverter` client service supporting remote URL conversion (`convertOfficeUrl`) and multipart file uploads (`convertOfficeFile`).
  - Added dedicated `./office` subpath export in `package.json` alongside root exports.
  - Exported office detection utilities: `isOfficeDocumentUrl`, `isOfficeFile`, `detectOfficeType`, `isOfficeExtension`, `SUPPORTED_OFFICE_EXTENSIONS`.
  - Exported TypeScript types: `OfficeConversionConfig`, `OfficeConversionState`, `OfficeFileType`, `OfficeDocumentOptions`, `UseOfficeDocumentResult`.
- **Top-Level SDK Version Export & About Modal Synchronization**:
  - Exported `VERSION` constant from `teamsync-pdf-viewer` public API.
  - Automated build-time version synchronization script (`scripts/sync-version.mjs`) ensuring parity across package and git tags.
  - Dynamic About modal reflecting the active release tag with a direct link to GitHub release notes.
  - Edge release endpoint (`/api/version`) caching GitHub release metadata at the CDN edge.

## [1.7.1] — 2026-09-15

### Fixed
- **Default Responsive Fit-Width**: Resolved an issue where omitting `initialScale` prevented `ResizeObserver` from auto-refitting the document when the browser window or viewer container resized. Now defaults to `'fit-width'` and `{ type: 'fit-width', ratio: 1.0 }` when no explicit numeric zoom is provided.
- **Dynamic Horizontal Page Centering**: Added live `containerDimensions` state tracking so that pages automatically re-center horizontally in real-time during window resize and sidebar toggles, eliminating stale pixel offsets and right-edge clipping.
- **Programmatic Zoom Tracking**: Fixed dangling programmatic scale flag when `newScale === scale` during minor resize steps so manual zoom interactions properly clear auto-fit mode.
- **Window Resize Event Listener**: Added window `resize` event listener alongside `ResizeObserver` for comprehensive container refitting across all viewport changes.

## [1.7.0] — 2026-09-15

### Added
- **Cross-Instance Document Linking**: Links referring to other documents or specific pages can now automatically load and navigate the destination document in a designated target `TeamSyncViewer` instance.
- **`targetViewer` Prop & Option**: Added `targetViewer` to `<TeamSyncViewer>` and `WebViewerOptions`, accepting another `WebViewerInstance`, a React ref (`useRef<WebViewerInstance>`), a getter function `() => WebViewerInstance | null`, or an instance ID string.
- **Static Viewer Instance Registry**: Added `WebViewerInstance.getInstance(id)`, `WebViewerInstance.registerInstance(id, inst)`, `WebViewerInstance.unregisterInstance(id)`, and automatic unregistration when the viewer is unmounted/destroyed.
- **`loadOrNavigate` & `openLink` APIs**: Added `instance.loadOrNavigate(documentUrl, page?)` (smoothly navigates to the page if the document is already loaded, or reloads at that page if not) and `instance.openLink(url, options?)`.
- **Dual Link Support (TeamSync Annotations & Embedded PDF Links)**:
  - Native embedded PDF `/Link` annotations are now extracted from PDF.js (`page.getAnnotations({ intent: 'display' })`) and rendered with interactive SVG hitboxes and tooltip preview.
  - Link annotations and sidebar comment links seamlessly route through the link handler.
- **"Other Doc" Tab in Insert Link Modal**: Added a dedicated 3rd tab to `InsertLinkModal` for configuring cross-document links with document URL and target page number.
- **`linkClicked` Event & Custom Handlers**: Added `linkClicked` event to `ViewerEventMap` with a cancellable `LinkClickEvent` supporting `event.preventDefault()`, plus `onLinkClick` and `resolveLinkUrl` props for URL mapping and event interception.
- **Public Utilities Export**: Exported `parseLinkTarget`, `isDocumentUrl`, `ParsedLinkTarget`, and `LinkClickEvent` from the library root.

## [1.6.1] — 2026-09-15

### Added
- **`initialWidthRatio` Option**: Added `initialWidthRatio?: number` (with `widthRatio?: number` as an alias) to `<TeamSyncViewer>` and `WebViewerOptions`, allowing clients to target an exact fraction of the available viewing width on initial load (e.g. `0.7` for 70% width).
- **Responsive PDF Container Resizing**: Added automatic `ResizeObserver` tracking on the document container to refit the open PDF responsively at 60fps via `requestAnimationFrame` when the viewer page, container, or sidebars resize while in a width-ratio, fit-width, or fit-page mode.
- **`responsive` Prop**: Added `responsive?: boolean` (defaults to `true`) to `<TeamSyncViewer>` and `WebViewerOptions` for explicit control over auto-refitting on container resize.
- **Public `calculateFitWidthScale` Utility**: Exported `calculateFitWidthScale(availableWidth, pageWidth, ratio?, minScale?, maxScale?)` from the public package root.
- **Ratio Support in `fitWidth` & `fitToWidth`**: Updated `instance.UI.fitWidth(ratio?)`, `instance.UI.fitToWidth(ratio?)`, and added direct instance methods `instance.fitWidth(ratio?)`, `instance.fitToWidth(ratio?)`, `instance.fitPage()`, and `instance.fitToPage()`.

## [1.6.0] — 2026-09-06

### Added
- **Whitespace-Tolerant Text Search**: Search queries now match across line breaks, multiple whitespace runs, tabs, NBSP (`\u00A0`), and other unicode whitespace variants seamlessly. Matches in normalized space while accurately reporting raw source coordinates and bounds.
- **Shared `pageText` Builder & Bounding Box Interpolator**: Unified raw text extraction and character coordinate mapping between PDF search and regex redactions via internal `buildPageText` and `boundsForRawRange` helpers.
- **Page-Scoped Search & Highlighting**:
  - Added additive 5th parameter `pages?: number[]` to `searchPdfText(doc, query, redactions, onProgress, pages)`.
  - Added `options.pages?: number[]` to `instance.searchText(query, options)`.
  - Added `scope?: 'document' | 'page'` to `instance.highlightSnippet(query, options)` allowing strict page restriction when navigating to snippet citations.
- **Sidebar Highlighting Precision**: Result `matchLength` now reflects the exact consumed raw glyph span, ensuring sidebar bold highlights match rendered page text identically.
- **Stable Search Results Sorting**: Corrected search result sorting to maintain page index ascending order while preserving intra-page ascending match order.

## [1.5.1] — 2026-09-06

### Added
- **`redactionsApplied` & `redactionsChanged` Events**: Added typed `redactionsApplied: { redactions: Redaction[] }` and `redactionsChanged: { redactions: Redaction[] }` events to `ViewerEventMap` available via `instance.on()`.
- **Public Redaction Callbacks**: Added `onRedactionsApplied?: (redactions: Redaction[]) => void` and `onRedactionsChange?: (redactions: Redaction[]) => void` props to `<TeamSyncViewer>` and `WebViewerOptions`.
- **Apply Confirmation Hook**: Threaded `onRedactionsApplied` through `DocumentViewerProps`, firing once per user click of Apply in the confirmation modal with the full combined list of applied redactions.
- **Public `getRedactions()` API**: Added `instance.getRedactions(): Redaction[]` to `WebViewerInstance` mirroring `getAnnotations()`, returning the live combined redaction list.

## [1.5.0] — 2026-09-05

### Added
- **Undo & Redo Annotation Actions**: Added dedicated Undo and Redo buttons to the Annotate toolbar with live state reflection bound to history, alongside existing keyboard shortcuts (`Cmd+Z`/`Ctrl+Z` and `Cmd+Shift+Z`/`Ctrl+Y`).
- **Underline, Strikeout & Squiggly Tools**: Added first-class text markup annotations with toolbar tools, stroke width and color controls, drag creation, selection tooltip quick actions, SVG rendering (straight lines and sinusoidal waves), full XFDF export/import roundtrip, and PDF export baking via `pdf-lib`.
- **Text Annotation Automatic Word-Wrapping**: Text annotations now automatically wrap multi-line text cleanly inside SVG `<foreignObject>` containers (`word-break: break-word`, `overflow-wrap: break-word`, `white-space: pre-wrap`) and in baked PDF exports via dynamic text wrapping.
- **Interactive 8-Handle Text Resizing**: Text annotations now feature an interactive selection bounding box with 8 resize handles (`nw`, `n`, `ne`, `e`, `se`, `s`, `sw`, `w`) with directional cursors, real-time live text reflow during drag, and single-step undo history.
- **Quick-Markup Selection Tooltip**: Extended the floating selection tooltip with `[Highlight]`, `[Underline]`, `[Strikeout]`, and `[Squiggly]` quick actions.

## [1.4.0] — 2026-09-04

### Added
- **Text Selection & Copying Support**: Users can now select and copy text directly from PDF pages in the viewer.
- **Select & Pan Tool Modes**: Added `'select'` as a first-class `ToolMode`. Defaulted `activeTool` to `'select'` (matching Adobe Acrobat, Chrome, and PDF.js). Added "Select Text" (`MousePointer`) and "Pan Tool" (`Hand`) toggle buttons to the top toolbar. Added `defaultTool?: 'select' | 'pan'` and `enableTextSelection?: boolean` props to `WebViewerOptions` and `<TeamSyncViewer>`.
- **Triple-Layer Copy Workflows**:
  - **Keyboard**: `Cmd+C` (macOS) / `Ctrl+C` (Windows/Linux) copies selected text to the clipboard.
  - **Native Context Menu**: Right-clicking selected text preserves the native browser context menu ("Copy", "Look Up", "Search", "Translate").
  - **Floating Quick-Copy Tooltip**: Rendered a sleek floating pill above active text selections with a `[Copy]` button and `✓ Copied!` visual feedback.
- **Public SDK APIs & Events**: Added `instance.getSelectedText(): string` and `instance.copySelectedText(): Promise<boolean>`, Apryse tool aliases in `instance.UI.setToolMode('select' | 'textSelect' | 'pan')`, and `textSelected` and `textCopied` events to `ViewerEventMap`.
- **Cross-Environment Clipboard Utility**: Exported `copyTextToClipboard` with modern `navigator.clipboard.writeText` and a hidden `document.execCommand('copy')` fallback for non-HTTPS and iframe environments.

### Fixed
- **Panning Drag Interference**: Drag-panning is now strictly scoped to `activeTool === 'pan'`, ensuring text selection click-and-drag is never hijacked.
- **SVG Overlay Pointer Events**: Configured SVG overlay to `pointerEvents: 'none'` in select and pan modes so clicks reach the text layer, while preserving `pointerEvents: 'all'` on individual annotation elements.
- **PDF.js v6 Text Layer CSS Variables**: Declared `--total-scale-factor: 1; --scale-factor: 1; --user-unit: 1; --min-font-size: 1; --scale-round-x: 1px; --scale-round-y: 1px;` on `.textLayer`, resolving collapsed 0px font sizes and heights. Styled `.textLayer span::selection` with transparent text so the underlying canvas raster remains crisp without double glyphs.

## [1.3.5] — 2026-09-04

### Fixed
- **Annotations Before Document Canvas**: Fixed bug where the SVG annotation overlay and transient citation highlights rendered synchronously over a still-blank white container on initial load, virtualized scroll (pages 2+), and post-open fit re-renders. Annotations now wait until the underlying page canvas has finished rendering its pixels before becoming visible.
- **`hideAnnotationsUntilPageRendered` Option**: Added `hideAnnotationsUntilPageRendered?: boolean` (defaults to `true`) across `WebViewerOptions`, `TeamSyncViewerProps`, and `DocumentViewerProps`.
- **`pageRendered` Lifecycle Event**: Added `pageRendered: { url: string; pageNumber: number }` to `ViewerEventMap` and `onPageRendered` callback to `TeamSyncViewerProps` and `DocumentViewerProps`, giving consumers a lifecycle hook whenever any page finishes canvas rendering.
- **Capped Zoom Level to 800%**: Changed `MAX_SCALE = 8.0` (800%), updated zoom stepping and boundary checks, and updated toolbar preset dropdown to cap at 800%.

## [1.3.4] — 2026-09-04

### Fixed
- **Mobile & Android Canvas Clamping**: Expanded `isMobileOrTablet()` to comprehensively detect Android and mobile devices, capping max dimension to 2048px and pixel buffer to 4.2 MP (~16MB) to eliminate canvas crashes and blank pages on mobile devices.
- **Render Task Lifecycle & Race Condition Fix**: Scoped `currentPage` locally within `renderCanvas` so cancelling in-flight renders during rapid zoom clicks never accidentally destroys resources of a newly scheduled page proxy.
- **Graceful Context Allocation Fallback**: Added half-resolution fallback if `getContext('2d')` ever encounters device memory pressure, preventing invisible pages.
- **Rapid Click Selection Prevention**: Added `userSelect: none` on toolbar zoom buttons to eliminate browser text selection during rapid clicking.

## [1.3.3] — 2026-09-04

### Fixed
- **Initial Programmatic Fit Scroll Compensation**: Fixed view jump on initial fit where scaling from seed 1.0 to ~2.27 at `scrollTop = 0` triggered viewport center compensation and hid page 1's top. Added `calculateScrollCompensation` with programmatic fit bypass and top-of-document boundary guard.
- **Capped Canvas Output Scale**: Capped `outputScale = Math.min(window.devicePixelRatio || 1, 2)` in `PageRenderer` and `LeftSidebar`, reducing GPU canvas raster memory and repaint strain on 3x+ Retina and mobile displays by over 55% while preserving 2x sharpness.
- **Scroll Shaking & Up-Front Dimension Reservation**: Replaced asynchronous sequential dimension streaming with up-front dimension measurement and space pre-allocation (`estimatePageDimensions`). Full scroll container height and row tops are reserved on the first frame, eliminating layout recalculations and page shifting/shaking during scrolling.
- **Exported Layout & Zoom Utilities**: Exported `calculateScrollCompensation`, `estimatePageDimensions`, `computeRowLayout`, `DEFAULT_FALLBACK_DIMS`, and related types from the package root.

## [1.3.2] — 2026-09-04

### Fixed
- **Hardware-Bounded Canvas Texture Clamping**: Fixed crash and invisible content when zooming past 800% (up to 1000%) by clamping internal raster buffers to safe hardware limits (`MAX_CANVAS_DIM` = 4096 / 8192 px, `MAX_CANVAS_PIXELS` = 16.7 MP / ~64MB buffer) while keeping CSS layout full-sized for smooth, distortion-free GPU scaling.
- **In-Flight Render Task Cancellation**: Resolved UI freezing and crashes during rapid clicking of `+` / `-` zoom buttons by cancelling running PDF.js render tasks directly by reference and releasing completed/cancelled page resources (`page.cleanup()`).
- **Immediate GPU Texture Deallocation**: Zeroed offscreen `tempCanvas` dimensions immediately after raster blitting to return GPU backing texture memory to the system without waiting for garbage collection.
- **Zoom Gesture Debouncing**: Added 150ms debounce on zoom changes to allow existing textures to scale at 60fps via CSS transforms before triggering expensive PDF.js vector rasterization upon motion settling.
- **Eliminated False Cache Invalidation in `React.memo`**: Removed stale `scrollTop` / `scrollLeft` checks in `PageRenderer`, preventing re-rendering of all mounted pages on every scroll and zoom frame.
- **Scale-Aware Virtualization Window**: Virtualized document rows dynamically based on zoom scale, keeping mounted pages to a maximum of 3 at high zoom levels.
- **Intuitive Zoom Stepping Curves & Controls**: Implemented responsive stepping curves (+0.25 under 2x, +0.5 under 5x, +1.0 above 5x), capped max zoom at 1000% (`MAX_SCALE = 10.0`), and disabled `+` / `-` toolbar buttons at boundary limits. Exported `MIN_SCALE`, `MAX_SCALE`, `clampScale`, `calculateNextZoomIn`, and `calculateNextZoomOut`.

## [1.3.1] — 2026-09-04

### Fixed
- **Settings & Keyboard Shortcuts Customization**: Fixed settings search bar filtering across all shortcuts and general settings. Resolved shortcut recording and key normalization for US keyboard layouts (such as `Meta+Shift+=` and `Meta+Shift+-`), enabled `Escape` cancellation, and added a "Reset to Defaults" option.
- **Cross-Component Shortcut Synchronization**: Replaced local hook state with a shared reactive pub/sub store backed by `window.localStorage`, ensuring shortcut customizations sync immediately across all active viewer instances.
- **Viewer-Side Shortcut Execution**: Enabled full shortcut action handling in the viewer, adding support for `SEARCH` (`Meta+F`), `FILE_PICKER` (`Meta+O`), `COPY` (`Meta+C`), and `PASTE` (`Meta+V`) alongside existing rotation and undo/redo shortcuts. Added an "Open PDF..." action to the header menu and window-level shortcut handling.
- **Sidebar Search Bar**: Enabled immediate search on `Enter` keypress, immediate query and highlight clearing, auto-focus when opening the search tab, and corrected box-sizing to eliminate container overflow.

## [1.3.0] — 2026-09-04

### Added
- **Programmatic & Reactive Page Navigation**: Added `instance.goToPage(pageNumber, options?)` and `instance.setCurrentPage(pageNumber)` (also available via `instance.UI.setCurrentPageNumber` and `instance.Core.documentViewer.goToPage`). Added reactive navigation when `page` or `initialPage` props update on `<TeamSyncViewer>` or `<DocumentViewer>` while the viewer is already open, enabling citation jumping without reopening documents.
- **Exported Text Search Utilities**: Extracted standalone asynchronous search function `searchPdfText(pdfDoc, query, redactions?, onProgress?)` and exported `usePdfSearch`, `searchPdfText`, `SearchResult`, and `SearchBounds` from the library root. Added `instance.searchText(query)` to execute document searches programmatically.
- **Transient Citation Highlights Layer**: Added dedicated transient highlights system (`TransientHighlight`, `instance.setTransientHighlights`, `instance.getTransientHighlights`, `instance.addTransientHighlight`, `instance.clearTransientHighlights`, and `instance.highlightSnippet`). Highlights render on an isolated overlay layer with pulse animations and tooltips without polluting `AnnotationManager`, `getAnnotations()`, or XFDF exports.

## [1.2.1] — 2026-09-01

### Fixed
- **The stylesheet no longer restyles the host application.** `dist/style.css` bundles
  `pdfjs-dist/web/pdf_viewer.css`, ~900 selectors written for pdf.js's own standalone viewer —
  including bare generic class names such as `.sidebar`, `.dialog`, `.toggle-button`,
  `.closeButton` and `.messageBar`. Only this package's own rules were scoped under `.tspdf-root`;
  the pdf.js ones shipped globally. Because the stylesheet is injected at runtime it won every
  cascade tie, so a host with its own `.sidebar` had it silently restyled (wrong width, white
  background, `position: relative` + `inset-block-start`) as soon as the viewer module loaded —
  which happens on preference selection, before any PDF is opened.

  Every selector is now scoped at build time, after nesting is flattened. `:root`/`html`/`body`
  are re-targeted to `.tspdf-root` rather than prefixed, so the custom properties the viewer's
  descendants read still resolve. `npm run verify:package` fails the build if any selector is
  unscoped, or prefixed more than once (which would match nothing and break the viewer's own
  styling).

## [1.2.0] — 2026-08-31

### Added
- **`AnnotationManager`** (`instance.annotationManager`, also `instance.Core.annotationManager`):
  the canonical annotation list with undo/redo, granular `annotationChanged` events
  (`add` | `modify` | `delete`, with an `imported` flag), authorship stamping
  (`currentUser`), edit permissions (read-only viewer, read-only annotation, other authors —
  `permissions.canEditOthers`) and programmatic `addAnnotations` / `updateAnnotation` /
  `deleteAnnotations` / `getAnnotationById`.
- **Native XFDF**: `annotationManager.importAnnotations(xfdf)` and
  `exportAnnotations({ annotList?, useDisplayAuthor? })` (bare fragments per annotation, or a full
  document). Reads Acrobat/Apryse XFDF (square, circle, line/arrow, ink, highlight quads, freetext,
  callout, sticky note, stamp with image data, link) and keeps everything else as read-only
  `opaque` annotations that re-export verbatim; unknown attributes/children (e.g. Apryse
  `trn-custom-data`) are preserved across a round-trip. Stable UUID ids double as the XFDF `name`.
- **Page geometry module** (`createPageGeometry`, `rectToPdf`, `quadPointsToRects`, …): the single
  authority for base-page-space ↔ PDF-user-space conversion, mirroring pdf.js's viewport transform.
- **Print** (menu item enabled, `instance.print()`): the exported document is printed through the
  browser's PDF viewer in a hidden frame.
- `instance.on('annotationChanged', …)` typed event; `Annotation.author/authorId/createdAt/
  modifiedAt/readOnly/strokes/rects` fields; multi-stroke ink and multi-rect highlights render.

### Fixed
- Export geometry: annotations are baked exactly where they were drawn (any page size, CropBox
  offset or intrinsic /Rotate) — replaces the hard-coded `scale = 1.5` conversion.
- Mixed page sizes: layout, scrolling, hit-testing and fit-to-width/page now use per-page
  dimensions instead of page 1's.
- Annotation ids were timestamps (collision-prone); now `crypto.randomUUID()`.

## [1.1.0] — 2026-08-31

### Breaking
- The npm entry point is now **side-effect free**: importing the package no longer touches `window`,
  never auto-mounts a demo viewer into `#root`, and no longer installs the iframe `postMessage` bridge.
  Those behaviours live in the demo/iframe application build only (`src/demo/main.tsx`,
  `npm run build:app`, `public/webviewer.js`).
- `react`, `react-dom` and `pdfjs-dist` are **peer dependencies** (previously `react` was a hard
  dependency, which could install a second React copy).
- The pdf.js **worker is no longer inlined** as a `data:` URL. Hosts must serve
  `pdf.worker.min.mjs` (matching their installed `pdfjs-dist`) and call `configurePdfAssets({ workerSrc })`
  or pass `assets={{ workerSrc }}` to `<TeamSyncViewer>`. This shrinks the bundle from 5.3 MB to
  well under 1 MB and works under strict Content-Security-Policies.
- The UMD build was removed (`pdfjs-dist` v6 is ESM-only, so it never worked for real consumers).
  Script-tag users are served by the iframe package.
- `DocumentViewer`, `Header`, `Sidebar` and `PageRenderer` are no longer exported — they are
  internal components with unstable props. Use `<TeamSyncViewer>` / `createWebViewer()`.
- Library styles are scoped under `.tspdf-root`; the global `*`/`body` resets moved to the demo.

### Added
- `<TeamSyncViewer>` — an embeddable, container-sized React component with a small, typed prop
  surface (`fileUrl`, `readOnly`, `currentUser`, `assets`, `withCredentials`, `toolbar`, `sidebars`,
  `initialScale: 'fit-width' | 'fit-page'`, `onReady`, `onDocumentLoaded`, `onDocumentLoadError(error, retry)`,
  `onFirstPageRendered`, `onPasswordRequired`, `onPageChange`, `onAnnotationsChange`).
- `createWebViewer(options, element)` (the old `WebViewer()` remains as a deprecated alias) returning a
  `WebViewerInstance` with `destroy()`, `loadDocument(url)`, typed `on()/off()` events
  (`documentLoaded`, `documentLoadError`, `firstPageRendered`, `pageChanged`, `annotationsChanged`,
  `toolChanged`, `destroy`), `getFileData()`, `getAnnotations()` and the legacy `UI`/`Core` facades.
- Per-instance event bus: several viewers can be mounted on one page without cross-talk; keyboard
  shortcuts apply to the focused viewer only.
- `configurePdfAssets()` for worker / CMap / standard-font / wasm locations.
- Real TypeScript declarations (`dist/index.d.ts`), `teamsync-pdf-viewer/style.css`, `"use client"`
  banner for React Server Components bundlers, `sideEffects` metadata, source maps.
- CI workflow (lint, typecheck, unit tests, library + demo builds, `publint` + `arethetypeswrong`
  package guards) and a first vitest suite.

### Fixed
- `package.json` `types` condition ordering and the non-existent `dist/style.css` export.
- Export (`getFileData`) no longer issues a `HEAD` probe nor re-downloads the document; it uses the
  bytes of the already-loaded document, so presigned/expiring URLs work.
- Pages with an intrinsic `/Rotate` render correctly; UI rotation now composes on top of it
  (search highlights and redactions were previously misplaced on such pages).
- Hard-coded signer email removed from digital-signature placeholders (uses `currentUser.name`).
- Watermark text no longer defaults to `user@example.com - Confidential` in embedded usage.
- Loading errors (including password-protected documents) are surfaced instead of being logged only.
- Truncated `LICENSE` replaced with the full CPAL-1.0 text; stale docs and package name fixed.

## [1.0.4] — 2026-08-15
- Historical release (never published to npm; 1.0.3 is the last 1.0.x on the registry).
