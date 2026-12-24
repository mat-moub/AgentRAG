# AgentRAG controls

Use the existing surface, line, ink, muted and accent tokens from `index.css`. Shared controls are exported by `ui.tsx`; Phosphor supplies icons.

## Dialog

`Dialog` is a sheet at the bottom of the screen on phones and a centred window from `sm`. The title stays in view while the content scrolls; the sheet closes by pulling its grabber, with the close button, Escape or a click on the backdrop, unless `dismissible` is false. Put the buttons in `DialogFooter`, as the last child (inside the form when there is one): it stays in view too, and stacks the buttons on phones with the last one, the main action, on top. Mark the control to focus first with `data-autofocus` when it is not the first field.

```tsx
<Dialog title="Rename folder" onClose={close} dismissible={!busy}>
  <form onSubmit={save}>
    <Field label="Name" value={name} onChange={change} />
    <DialogFooter><Button variant="secondary" onClick={close}>Cancel</Button><Button type="submit">Save name</Button></DialogFooter>
  </form>
</Dialog>
```

The actions of an item (folder, document, graph) use `ActionsPanel.tsx`: a non-modal menu at the button that opened it from 1024px (`placement` puts it beside or below), the same sheet elsewhere.

## Select

`Select` is the controlled single-selection dropdown for AgentRAG. Use it instead of native `<select>` controls to keep the trigger, option list, keyboard highlighting and selected checkmark consistent.

```tsx
import { Select } from './ui'

<Select
  label="Access"
  value={role}
  onValueChange={setRole}
  options={[
    { value: 'read', label: 'Read', description: 'Consult and ask questions' },
    { value: 'write', label: 'Write', description: 'Also manage folder content' },
  ]}
/>
```

- Required props: `label`, `value`, `options`, `onValueChange`. Values are strings; an empty string is a valid value.
- Options support `description`, `icon`, `meta`, `depth`, `disabled`, and `keywords`. `selectedLabel` displays a longer context, such as a full folder path, on the closed trigger and names the option for assistive technology.
- Set `searchable` for longer lists. Search matches labels, descriptions and keywords without case or accent sensitivity. Customize `searchPlaceholder` and `emptyMessage` as needed.
- Use `id` with a visible `<label htmlFor>` and `aria-describedby` for guidance. `label` remains the required accessible name. `name` adds a hidden form field when native FormData submission is needed.
- Navigation: arrows, Home/End, Enter/Space, typeahead for short lists, Tab to leave, Escape to cancel without closing a parent dialog. Moving through options does not commit a value; choosing the current value closes without calling `onValueChange`.
- The native popover top layer keeps menus visible above modal dialogs and scroll containers. Positioning adapts above/below the trigger, to viewport edges, scrolling, resizing and the mobile keyboard. Browsers without the Popover API use the same positioned menu inline.
- Outside clicks dismiss without taking focus from the clicked control. Choosing or cancelling restores focus to the trigger. Disabled options cannot be selected.

## FolderSelect

Use `FolderSelect` for document destinations, moves and research scope. It wraps `Select` with folder names, full selected paths, hierarchy, private/shared metadata, access descriptions and folder search.

Its controlled `value` is a folder ID or `null` for the virtual root. Supply only folders allowed for the operation; the component never grants permissions. Configure `rootLabel`, `rootDescription` and `includeRoot` for the context. An unavailable selected folder remains visible as a disabled option, so it cannot silently become a different destination.

```tsx
import { FolderSelect } from './FolderSelect'

<FolderSelect
  label="Destination"
  folders={folders.filter(folder => folder.canWrite)}
  value={folderId}
  onValueChange={setFolderId}
/>
```

## Brand and Mascot

`Brand` shows the head of Terrier, the mascot, and the Terrier Hub wordmark; `compact` keeps only the head (chat
answers, small headers). `Mascot` shows Terrier in one of its scenes (`hero`, `dig`, `read`, `connect`, `sniff`) on
a soft primary disc. It is decorative and hidden from assistive technology, so put it beside text that carries the
meaning, and size it with a width utility:

```tsx
import { Mascot } from './Mascot'

<Mascot scene="read" className="w-36 sm:w-44" />
```

The images come from `scripts/export_brand.py`; see the Branding section of `DESIGN_SYSTEM.md`.
