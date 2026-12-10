# Palette journal

Critical, codebase-specific lessons for the `palette` persona sweep. Merged from the Jules-era
`.Jules/palette.md` and `.jules/palette.md` on 2026-11-02.

## 2024-03-24 - Async Loading States

**Learning:** Found inconsistent loading states across modals, including one using an emoji (`⏳`) instead of a proper icon, and missing `aria-busy` attributes for screen readers during async operations.
**Action:** Always add `aria-busy={isLoading}` to buttons triggering async actions, and use consistent SVG spinners (`icon-[lucide--loader-2]`) instead of emojis or text-only changes to provide clear, accessible feedback.

## 2024-04-11 - Hover-only Action Button Accessibility

**Learning:** Action buttons that only appear on parent hover (`opacity-0 group-hover:opacity-100`) create an accessibility trap for keyboard users because the buttons remain invisible (opacity 0) even when tabbed to, making them unusable for non-mouse users.
**Action:** Always pair `group-hover:opacity-100` with `focus-within:opacity-100` (on a wrapper) or `focus:opacity-100` (directly on the button) to ensure interactive elements are visible when they receive keyboard focus.

## 2026-04-13 - Modal Dialog Accessibility

**Learning:** Found several full-screen or prominent overlay components (like ShareModal, MergeNodesDialog, and ConfirmationModal) that lacked proper ARIA dialog roles, making them opaque to screen readers.
**Action:** Always wrap custom modal components with `role="dialog"`, `aria-modal="true"`, and explicitly link them to a title using `aria-labelledby` (with an `id` on the title element) to ensure screen readers correctly interpret them as focused dialogs.

## 2026-04-17 - Tablist Accessibility

**Learning:** Found custom tabbed interfaces (like in `BulkLabelDialog.svelte`) that were built with standard buttons but lacked proper ARIA tab roles, making them confusing for screen reader users who couldn't identify the grouped relationship or the selected state.
**Action:** Always wrap tab groups with `role="tablist"` and `aria-label`, assign `role="tab"` and `aria-selected` to the tab buttons, and link them to their content using `role="tabpanel"`, `id`, and `aria-labelledby` to ensure the structure is correctly announced as an interactive tab list.

## 2026-04-19 - Clickable Div Accessibility

**Learning:** Svelte `a11y_click_events_have_key_events` and `a11y_no_static_element_interactions` warnings on clickable `<div>` elements are best resolved by converting them to semantic `<button type="button">` elements.
**Action:** When creating clickable overlays (like map entries) with `group-hover:opacity-100`, use a `<button>`, add an `aria-label`, and include `focus:opacity-100` plus a strong visible focus style such as `focus-visible:ring-2 focus-visible:ring-offset-2` so keyboard users can navigate to and trigger them natively without `svelte-ignore` comments.

## 2026-04-23 - Icon Button Naming

**Learning:** Icon-only buttons that rely only on `title` are not announced reliably by screen readers, even when the hover tooltip looks correct for mouse users.
**Action:** Always add an explicit `aria-label` to icon-only buttons, even if they already have a `title`, so assistive technology gets a stable accessible name.

## 2024-05-18 - [Add aria-expanded to Submenu Triggers]

**Learning:** Found that custom context menus and submenus in interactive canvas areas (like MapView) often lack standard accessibility attributes (`aria-haspopup`, `aria-expanded`). This makes it difficult for screen reader users to know if a button opens a menu and whether it is currently open.
**Action:** Always add `aria-haspopup="menu"` and dynamically bind `aria-expanded={isOpen}` to buttons that toggle submenus or popups, especially in complex interactive components where standard HTML select/menu elements are not used.

## 2026-05-03 - ARIA roles on Modals

**Learning:** When creating or updating custom modal/dialog components (e.g., those using floating backdrops like `fixed inset-0`), strictly ensure screen reader accessibility by applying `role="dialog"`, `aria-modal="true"`, and an explicit `aria-label` or `aria-labelledby` directly to the main inner container element.
**Action:** Add ARIA dialog roles, aria-modal, and appropriate labels to VTTGridSettings, CategorySettings icon picker sub-modal, and ZenModeModal.

## 2026-05-07 - Focus vs Focus-Visible Accessibility

**Learning:** When making components keyboard accessible, using standard `focus:` styles often results in ugly outlines appearing for mouse users after they click a button. This discourages developers from adding focus states at all.
**Action:** Use Tailwind's `focus-visible:` utility classes (e.g., `focus-visible:ring-2 focus-visible:ring-theme-primary focus-visible:outline-none`) rather than standard `focus:` classes to guarantee clear focus rings for keyboard users without displaying them during mouse interactions.

## 2026-05-07 - Button Types in Svelte

**Learning:** Non-submit buttons in Svelte components can accidentally submit forms if they are ever wrapped in a `<form>` context and don't explicitly have a type.
**Action:** Always explicitly define `type="button"` on generic buttons to prevent unexpected form submission behavior.

## 2026-05-11 - Toggle Button State

**Learning:** Found custom toggle buttons (like the VTT mode switchers) that change visual state via classes but don't communicate their "pressed" status to screen readers, making it impossible for non-visual users to know which mode is active.
**Action:** Always add `aria-pressed={isActive}` to button elements that function as state toggles, ensuring their programmatic state matches their visual state.

## 2026-05-15 - DetailFooter Accessible Loading State

**Learning:** Found the Save button in `DetailFooter.svelte` was relying on an inaccessible text-only `animate-pulse` class ("SAVING...") without a visual spinner and lacking an `aria-busy` state, making the loading state less obvious and invisible to assistive technology.
**Action:** Replaced text-only pulse with the standard SVG spinner (`icon-[lucide--loader-2] animate-spin`) next to static "SAVING..." text, and explicitly bound `aria-busy={isSaving}` on the parent button.

## 2026-05-16 - Focus Visible for VTT Grid Settings

**Learning:** Interactive buttons within modals and menus often miss explicit keyboard focus indicators if they only use mouse-centric hover classes.
**Action:** Add Tailwind focus-visible utilities to ensure accessibility without degrading the mouse user experience.

## 2024-06-17 - Button Toggle State Accessibility\n\n**Learning:** Found custom toggle buttons (like the App Appearance theme switchers) that changed visual state via classes but didn't communicate their "pressed" status to screen readers, making it impossible for non-visual users to know which mode was active.\n**Action:** Always add `aria-pressed={isActive}` to button elements that function as state toggles, ensuring their programmatic state matches their visual state.\n

## 2026-07-01 - Tiptap BubbleMenu Accessibility

**Learning:** Interactive toolbar components like Tiptap BubbleMenus need buttons to be explicitly marked with `type="button"` to prevent unexpected form submissions, and require `aria-label` and `title` tooltips for icon-only buttons so mouse and keyboard users receive standard hints. Inner icons should also be marked `aria-hidden="true"` to avoid redundant announcements.
**Action:** Add `type="button"`, `title` tooltips matching keyboard shortcuts (e.g., 'Bold (Cmd+B)'), and `aria-hidden="true"` on inner icon elements for all formatting buttons in Tiptap bubble menus, matching the main editor toolbar standards.

## 2024-11-20 - Full-Screen Overlay Cursors

**Learning:** When converting full-screen clickable `<div>` backdrops (like modal or menu dismiss overlays) to semantic `<button>` elements to resolve accessibility warnings, the entire screen gets a pointer cursor because it's technically a button, which is confusing UX.
**Action:** Always add the `cursor-default` utility class to full-screen backdrop buttons to ensure the mouse cursor remains a standard arrow over the non-interactive areas.

## 2024-11-20 - Icon-only Button Accessibility in SessionHubWidget

**Learning:** Found multiple icon-only buttons (like zap, pin, and trash) in `SessionHubWidget.svelte` that lacked `aria-label` attributes and had their inner `span` icons visible to screen readers. This makes them opaque or confusing for assistive technology users.
**Action:** Added `aria-label` to these icon-only `<button>` elements matching their visual `title` tooltips, and added `aria-hidden="true"` to the inner decorative icon `<span class="icon-[...]">` elements.

## 2026-07-09 - Add aria-hidden to decorative icons

**Learning:** Icon-only buttons with `aria-label` should also have `aria-hidden="true"` applied to the inner icon spans (e.g. `<span class="icon-[...]" aria-hidden="true">`) to prevent screen readers from reading confusing redundant class names and ensure they only announce the parent's `aria-label`.
**Action:** Always add `aria-hidden="true"` to icon spans within `aria-label` buttons during UI creation or accessibility passes.

## 2026-07-09 - ARIA hidden on Icon Buttons

**Learning:** Found that custom icon-only buttons often had `aria-label` attributes on the button element but were missing `aria-hidden="true"` on the inner icon element, causing screen readers to potentially announce the icon element redundantly or confusingly.
**Action:** When creating buttons with an `aria-label` or visible text, explicitly add `aria-hidden="true"` to any inner decorative icon elements (e.g., `<span class="icon-[...]">`) to prevent screen readers from announcing redundant or confusing elements.

## 2025-07-14 - Add type button to toolbar buttons

**Learning:** Interactive toolbar components, especially within editors, should explicitly define type="button" to avoid inadvertently submitting surrounding forms.
**Action:** When adding new toolbar components or buttons to existing toolbars, always include type="button" to ensure correct component behavior regardless of its surrounding context.

## 2026-07-16 - Add aria-busy to async buttons

**Learning:** Found multiple buttons with loading states (animate-spin) that correctly disabled interactions but were missing aria-busy attributes, making the loading state opaque to screen readers.
**Action:** Always add aria-busy={isLoading} to buttons that trigger async actions to provide clear, accessible feedback to assistive technologies.

## 2026-07-19 - Add aria-busy to async buttons

**Learning:** Buttons handling asynchronous actions (like saving or generating) need to correctly communicate their loading state to screen readers, even if they're visually disabled or show a loading spinner.
**Action:** Always add `aria-busy={isLoading}` to buttons executing async operations to ensure screen readers are aware of the busy state.

## 2026-07-20 - Add aria-hidden and type button to Graph Toolbar

**Learning:** Found multiple icon-only buttons in `GraphToolbar.svelte` that relied on outer `aria-label` attributes but didn't hide their inner SVG-based span icons (`aria-hidden="true"`) and lacked explicit `type="button"` attributes. This can cause redundant screen reader announcements and risk accidental form submission if the toolbar is ever wrapped in a form.
**Action:** Always add `aria-hidden="true"` to inner decorative icons within icon-only buttons, and ensure all toolbar buttons have `type="button"`.

## 2024-07-29 - [Button Spinners and Accessibility]

**Learning:** Found multiple buttons with loading states (like export/import and push/pull to drive) that relied only on text changes or disabled states, lacking visual spinners and proper accessibility attributes like `aria-busy` and `type="button"`.
**Action:** Always swap static icons to animated spinners (`icon-[lucide--loader-2] animate-spin`) during async operations, add `aria-busy`, ensure `type="button"` is set, add `aria-hidden="true"` to inner icons, and ensure explicit `focus-visible` states are present.

## 2026-07-21 - ARIA hidden on decorative icons inside components

**Learning:** Found decorative icons (like `icon-[lucide--sparkles]` or category icons) used inside `Autocomplete.svelte` option buttons and `InlinePreviewOverlay.svelte` status indicators that lacked `aria-hidden="true"`. Without this, screen readers might announce these decorative spans redundantly.
**Action:** Always add `aria-hidden="true"` to inner decorative icon spans, even if they are dynamically rendered (like category icons) or part of complex status overlays, to ensure a clean screen reader experience.

## 2026-07-22 - Missing aria-hidden on contextual chat actions

**Learning:** Found multiple icon-only contextual action buttons in chat transcripts (like `startEditMessage` and `deleteHostTranscript`) that lacked both explicit `aria-label` attributes (relying solely on `title` which is insufficient for screen readers) and `aria-hidden="true"` on their inner decorative icons.
**Action:** Always add explicit `aria-label`s to icon-only action buttons (even if they have `title` tooltips) and add `aria-hidden="true"` to inner icon elements, especially inside complex, repetitive lists like chat transcripts.

## 2026-08-13 - StatSheetTemplateSettings Loading Spinner Indicator

**Learning:** Found the Save copy button in `StatSheetTemplateSettings.svelte` lacked a visual loading spinner during asynchronous saving operations, relying solely on text change while preserving `aria-busy={isSavingVaultCopy}`.
**Action:** Swapped the static icon for standard animated spinner (`icon-[lucide--loader-2] animate-spin`) during active save states while maintaining `aria-busy` and disabled states on the parent button.

## 2026-08-14 - Dropdown Button Types in Autocomplete

**Learning:** Svelte dropdown items acting as options (like those in Autocomplete) rendered as generic `<button>` elements without explicit `type="button"` can unintentionally trigger forms if their parent component is wrapped inside one, causing disruptive page reloads.
**Action:** Always add `type="button"` to non-submit buttons, particularly in reusable components that might be embedded anywhere.

## 2025-02-18 - Decorative Icons in Modals

**Learning:** Decorative icons (using the `icon-[lucide--...]` pattern) nested inside functional `<button>` or `<a>` elements within global modals like `SettingsModal.svelte` frequently lack `aria-hidden="true"`, causing screen readers to mistakenly announce structural visual hints rather than relying solely on the text label.
**Action:** Always scan for unhidden `icon-[...]` spans inside interactive elements and apply `aria-hidden="true"` to them to declutter the accessibility tree.

## 2025-02-18 - Missing Type and ARIA in Dice Components

**Learning:** Decorative icons inside interactive elements like `RollLog.svelte` and `DiceVault.svelte` frequently lack `aria-hidden="true"`, causing screen reader verbosity. Additionally, dynamic buttons (like generated dice buttons and expand/collapse logs) often miss `type="button"`, risking accidental form submissions if wrapped in a parent form.
**Action:** When creating or reviewing components with dynamically generated buttons or internal decorative spans (especially those derived from helpers like `getDiceIcon`), enforce `type="button"`, `aria-label`, and `aria-hidden="true"` as standard practice.

## 2026-06-12 - Semantic Modal Backdrops\n**Learning:** Found multiple modals (including `EdgeEditorModal`) using `div` elements with `svelte-ignore` comments for backdrops. This anti-pattern prevents keyboard navigation and violates accessibility rules.\n**Action:** Replace the `div` backdrops with semantic `<button type="button">` elements. Ensure they have proper ARIA labels (e.g., `aria-label="Close dialog"`) and focus styling (`focus-visible:ring-2 focus:outline-none focus-visible:ring-inset`) to allow screen readers and keyboard users to correctly navigate and interact with the overlays. Add `onpointerdown={(e) => e.preventDefault()}` to prevent the backdrop from stealing focus when close is aborted. For modals where focus can move away from the trigger input (e.g. into result lists), add `onkeydown` and `tabindex="-1"` to the dialog container so Escape is always caught.

## 2024-11-20 - Ensure type="button" and aria-hidden on decorative generator icons

**Learning:** Found multiple `<button>` elements (like "Surprise Me" buttons in generator form fields) that lacked explicit `type="button"`, posing a risk of unintended form submissions when wrapped inside a form component. In addition, their inner decorative `<span class="icon-[...]">` tags lacked `aria-hidden="true"`, causing screen readers to potentially announce unnecessary structural visual hints.
**Action:** Always verify `<button>` tags specify `type="button"` unless they act as a submit button. For buttons containing visible descriptive text, explicitly assign `aria-hidden="true"` to any decorative icon elements to avoid screen reader verbosity.

## 2024-11-20 - Add aria-hidden to decorative layout icons

**Learning:** Found multiple layout components like `AppHeader.svelte` and `MobileMenu.svelte` containing buttons with `aria-label`s or descriptive text that had inner decorative `<span class="icon-[...]">` elements without `aria-hidden="true"`. This pattern across global layout components causes unnecessary screen reader verbosity on every page load.
**Action:** When reviewing or creating global navigation or layout components, ensure all decorative icons nested inside interactive elements explicitly declare `aria-hidden="true"`.

## 2024-05-15 - Decorative Inner Icons

**Learning:** Screen readers might announce confusing CSS class names (like `icon-[lucide--copy]`) for inner decorative spans inside buttons if they lack `aria-hidden="true"`, even when the button contains descriptive text.
**Action:** Always add `aria-hidden="true"` to decorative inner icon elements (e.g. `<span class="icon-[...]">`) when they accompany visual descriptive text or an `aria-label` inside interactive elements.

## 2026-11-20 - Add type button and aria-hidden to share modal elements

**Learning:** Svelte dropdown items acting as options (like those in Autocomplete or ShareModal) rendered as generic `<button>` elements without explicit `type="button"` can unintentionally trigger forms if their parent component is wrapped inside one, causing disruptive page reloads. Also, decorative icons inside those buttons or headings need `aria-hidden="true"`.
**Action:** Always add `type="button"` to non-submit buttons, particularly in reusable components that might be embedded anywhere, and ensure all inner decorative `<span class="icon-[...]">` tags have `aria-hidden="true"`.

## 2024-05-18 - Silhouettes App Button Accessibility

**Learning:** Found several buttons in `apps/web/src/routes/(marketing)/silhouettes/+page.svelte` containing decorative icon elements (`<span class="icon-[...]"></span>`) inside buttons that already have `aria-label` or clear text descriptions. These inner icons are missing `aria-hidden="true"`, which causes screen readers to redundantly announce confusing CSS class names.
**Action:** Always add `aria-hidden="true"` to inner icon spans within interactive elements that are already labeled (via `aria-label` or inner text).

## 2024-05-19 - ARIA hidden on decorative icons inside modal components

**Learning:** Found multiple decorative icons (like `icon-[lucide--database]`, `icon-[lucide--lock]`) inside modals (`MobileCreateEntitySheet.svelte`, `ImagePromptReviewModal.svelte`, `SearchModal.svelte`) that were missing `aria-hidden="true"`. This causes screen readers to redundantly announce confusing CSS class names.
**Action:** Always verify decorative `<span class="icon-[...]">` tags have `aria-hidden="true"` inside modal and layout components, particularly when accompanying descriptive text or inside buttons.

## 2025-02-14 - Ensure explicit aria-label for icon-only buttons

**Learning:** Even when `title` attributes are present, icon-only buttons might not be consistently announced optimally by all screen readers. Providing an explicit `aria-label` along with `aria-hidden="true"` on the inner icon is the safest and most standard pattern for ensuring maximum accessibility compatibility for icon buttons.
**Action:** When adding or reviewing icon-only buttons, always ensure an explicit `aria-label` is used on the `<button>` element and the decorative inner `<span>` icon uses `aria-hidden="true"`.

## 2024-05-20 - Incomplete Application of aria-hidden

**Learning:** When adding `aria-hidden="true"` to inner decorative icons within a button, you must ensure that _all_ sibling decorative spans inside that specific button context are targeted, rather than just the first one. Missed sibling icons (like an adjacent list-checks icon next to a chevron) will still be redundantly announced by screen readers.
**Action:** When inspecting a target element for accessibility attributes, review the entire block (e.g., using `grep -B 5 -A 10`) to identify all inner decorative `<span>` tags, and ensure `aria-hidden="true"` is applied comprehensively to all relevant sibling tags within that button.

## 2025-02-13 - Added missing aria-hidden attributes

**Learning:** Added missing aria-hidden to decorative icons to prevent screen readers from reading confusing CSS class names.
**Action:** Always add aria-hidden="true" to purely decorative icons (like <span class="icon-[...]">) in Svelte components.

## 2024-05-21 - Silhouettes App Button Accessibility

**Learning:** Found several decorative icon elements (`<span class="icon-[lucide--...]"></span>`) inside context-rich interactive elements and notifications in the Silhouettes gallery page (`apps/web/src/routes/(marketing)/silhouettes/+page.svelte`) that already had clear text descriptions or context but missed `aria-hidden="true"`. This caused screen readers to redundantly announce confusing CSS class names.
**Action:** Always add `aria-hidden="true"` to inner decorative icon spans within interactive elements that are already labeled (via inner text) or inside visual status indicators like toast notifications.

## 2024-05-22 - Staging File Contamination during Tests

**Learning:** Running `bun run build` can inadvertently modify or generate files like `sitemap.xml`, `llms-full.txt`, and `bun.lock`, which may get staged and pollute the PR scope.
**Action:** Always verify `git status` and specifically unstage/revert unrelated files (e.g., using `git rm --cached <file>` followed by `git checkout HEAD -- <file>`) before committing to keep the PR focused.

## 2026-09-24 - Add loading spinners and aria-busy to revoke share buttons

**Learning:** Buttons handling asynchronous state (like revoking shared generators in `my-stuff`) need visual loading spinners (rather than just text changes) and `aria-busy` to effectively communicate their loading state to visual and screen reader users.
**Action:** Always add `aria-busy={isLoading}` and swap static icons to animated spinners (`icon-[lucide--loader-2] animate-spin`) during active states for async actions.

## 2024-11-06 - Decorative Icons should use aria-hidden="true"

**Learning:** For accessibility in Svelte components, whenever a button, link, or visual status indicator contains an inner decorative icon (e.g., `<span class="icon-[...]">`) alongside an `aria-label` or descriptive text, ensure the inner icon element explicitly includes `aria-hidden="true"`. This prevents screen readers from redundantly announcing confusing CSS class names.
**Action:** Always add `aria-hidden="true"` to pure decorative icons like `<span class="icon-[lucide--globe]"></span>` when fixing accessibility.

## 2024-09-27 - Icon-only buttons lacking aria-hidden and aria-label

**Learning:** I noticed that some icon-only buttons or buttons with decorative icons do not have proper `aria-hidden="true"` attributes on the inner `<span>` element (which contains the icon class) or an `aria-label` on the button itself. This violates accessibility rules, as screen readers might announce confusing CSS class names or not understand the button's purpose. I found some examples in `apps/web/src/routes/(app)/+page.svelte`, `apps/web/src/routes/(app)/timeline/+page.svelte`, and `apps/web/src/routes/(app)/guest/[publishId]/+page.svelte`.

**Action:** When adding icons inside buttons, always ensure that the inner `<span>` containing the icon class has `aria-hidden="true"`. Also, ensure that buttons have a descriptive `aria-label` or clear, readable text.

## 2025-02-18 - Missing ARIA on community template modals

**Learning:** Svelte dropdowns, action buttons, or interactive elements within generic modals (like `TemplateImportModal`, `EntityTemplatePublishModal`, `ReportListingModal`, and `EntityTemplateInstallModal`) can contain decorative icons (`<span class="icon-[lucide--...]">`). Although the elements containing them often have clear text descriptors or descriptive `aria-label` attributes, the decorative inner icons may be missing `aria-hidden="true"`, risking screen readers announcing the CSS icon classes unnecessarily.
**Action:** Always add `aria-hidden="true"` to purely decorative icons nested inside actionable buttons across generic overlay or modal components.

## 2024-10-09 - Decorative Dynamic Icons

**Learning:** When using dynamic class names for icons inside Svelte components (e.g. `<span class="{item.icon}">`), it's easy to forget `aria-hidden="true"`, which causes screen readers to redundantly announce confusing class names if they aren't explicitly hidden, even when they reside alongside visible descriptive text or within a button with an `aria-label`.
**Action:** Always include `aria-hidden="true"` on inner decorative icon elements, regardless of whether their classes are static or dynamic.

## 2024-11-20 - Add aria-pressed to toggle buttons

**Learning:** When filter chips or selection cards act as toggle buttons (e.g. Genre chips, Category chips, Palette selectors, and Silhouette cards), adding `aria-pressed={isActive}` correctly communicates the pressed/selected state to screen readers, improving the accessibility of custom interactive elements.
**Action:** Always add `aria-pressed={isActive}` or `aria-pressed={isSelected}` to toggle-like buttons or selection cards.

## 2026-10-26 - [Always explicitly hide decorative icons from screen readers]

**Learning:** Found several visually decorative icons inside buttons and toggles across the web app that lacked 'aria-hidden="true"'. These elements disrupt screen reader flow by announcing redundant or confusing class names alongside the visible label text.
**Action:** Whenever adding or maintaining buttons, links, or toggles that contain decorative icons alongside textual labels, ensure the inner icon element explicitly includes 'aria-hidden="true"'.

## 2026-11-01 - Contextualizing Ambiguous Feedback Buttons

**Learning:** Short feedback action labels like "Yes/No" are ambiguous when read out of context by a screen reader (e.g., in a rotor list of buttons). Adding descriptive `aria-label`s and tooltips clarifies the action's intent without cluttering visual space.
**Action:** Add explicit `aria-label` and `title` values (e.g., "Yes, this was useful") to buttons that rely heavily on surrounding textual context to make sense.

## 2026-04-13 - Modal Dialog Accessibility

**Learning:** Icon-only buttons or buttons with sparse descriptions often miss `aria-label` attributes which makes them inaccessible for screen-readers. Examples include the delete button in the label settings and era editor, as well as apply/dismiss proposal buttons.
**Action:** When working on Svelte components or reviewing existing ones, ensure that `aria-label` is populated using context variables (e.g., `{era.name}`) to provide clear actions for screen readers.

## 2026-03-12 - Custom Context Menu Roles

**Learning:** Svelte context menus built with fixed `div`s sometimes default to `role="presentation"` or no role at all. However, screen readers rely on explicit semantic roles like `role="menu"` on the outer container and `role="menuitem"` or `role="menuitemcheckbox"` on child items to correctly interpret and navigate the list of actions.
**Action:** When creating or modifying custom context menus, dialogs, or dropdowns, ensure the root container uses `role="menu"` (with an `aria-label`) and that every interactive child element explicitly sets `role="menuitem"` or an appropriate equivalent.

## 2026-03-12 - Missing Focus Visible Styles on Icon-only Buttons

**Learning:** Icon-only buttons often miss `focus-visible:ring-2` or similar keyboard focus classes in Tailwind which makes them harder to locate for keyboard users.
**Action:** When working on Svelte components or reviewing existing ones, ensure that `focus-visible` classes are populated to provide clear focus indicators for keyboard navigation.

## 2026-06-04 - Floating Dialog Backdrop Accessibility

**Learning:** Found an `a11y_click_events_have_key_events` and `a11y_no_static_element_interactions` warning on a `div` used as a floating dialog backdrop in `QuickNoteScratchpad.svelte`. This pattern makes it difficult for keyboard users to interact with or understand the backdrop's function (closing the dialog).
**Action:** When implementing floating dialogs or modals with clickable background overlays, use a semantic `<button type="button">` with `aria-label="Close [Modal Name]"`, `w-full h-full`, and proper keyboard focus classes (like `focus-visible:ring-2 focus:outline-none focus-visible:ring-inset`) instead of ignoring the accessibility warnings on a `div`. Ensure this backdrop `<button>` is a sibling of the main modal `div` container, as HTML specs forbid nesting a modal block inside a button.

## 2024-06-13 - Hidden ARIA decorative icons inside buttons

**Learning:** Svelte components frequently include decorative icons (such as those from `icon-[lucide--*]`) inside buttons that already provide an `aria-label` or visible text. Without explicitly hiding them, screen readers may interpret or announce redundant text or confusing graphics.
**Action:** When adding or updating buttons with decorative icon spans (e.g. `<span class="icon-[lucide--...]"></span>`), always add `aria-hidden="true"` to the icon element so assistive technologies ignore the decoration and focus on the parent button's accessible name.

## 2026-06-12 - Semantic Modal Backdrops

**Learning:** Found multiple modals (`ConfirmationModal`, `ChangelogModal`, `ImagePromptReviewModal`, `SettingsModal`, `SearchModal`, `ShareModal`) using `div` elements with `svelte-ignore` comments for backdrops. This anti-pattern prevents keyboard navigation and violates accessibility rules.
**Action:** Replace the `div` backdrops with semantic `<button type="button">` elements. Ensure they have proper ARIA labels (e.g., `aria-label="Close dialog"`) and focus styling (`focus-visible:ring-2 focus:outline-none focus-visible:ring-inset`) to allow screen readers and keyboard users to correctly navigate and interact with the overlays. Add `onpointerdown={(e) => e.preventDefault()}` to prevent the backdrop from stealing focus when close is aborted. For modals where focus can move away from the trigger input (e.g. into result lists), add `onkeydown` and `tabindex="-1"` to the dialog container so Escape is always caught.

## 2026-12-01 - Keep focus rings visible on dark modal backdrops

**Learning:** A `theme-primary` focus ring can fall below 3:1 against the fixed `bg-black/80` layer in several world themes, even when the theme token is readable on its normal surface.
**Action:** Calculate focus-ring contrast against the overlay’s worst composited background; use a high-contrast ring such as white on dark modal backdrops and cover the class in the component test.

## 2026-12-04 - Name date navigation with its destination

**Learning:** A button that displays a date can expose only that date as its accessible name, even when its `title` explains the action.

**Action:** For clickable dates, include both the displayed date and navigation action in `aria-label`, keep the tooltip if useful, and hide the decorative calendar icon.

## 2026-12-05 - Connect visible slider labels

**Learning:** Text next to a range input does not name it unless the label is explicitly associated with the control.

**Action:** Link visible range labels to their inputs with matching `for` and `id` attributes. Keep a separate value readout out of the label when the native slider already announces that value.

## 2026-12-08 - Keep backdrop buttons inside the focus loop

**Learning:** The shared `focusTrap` only cycles focusable controls inside its dialog root, so a sibling backdrop button outside the root can be skipped by keyboard navigation.

**Action:** Put clickable backdrop buttons inside the dialog root as siblings of the foreground content, behind the controls, so they remain in the modal focus loop without wrapping the dialog in a button.

## 2026-12-09 - Keep backdrop actions last in dialog focus order

**Learning:** The shared `focusTrap` initially focuses the first focusable descendant, so a backdrop button placed before dialog content receives focus before the form or primary action.
**Action:** Keep backdrop buttons inside the focus trap root, after foreground controls in DOM order, and layer them behind the dialog so they remain keyboard reachable without stealing initial focus.
