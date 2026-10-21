import type { FieldDef, FieldValue, WritableValue } from "@brain/shared";
import { useRef, useState, type KeyboardEvent } from "react";

import { fieldText } from "../fields/field-value-view.tsx";
import { SelectField } from "../ui/select-field.tsx";
import { DatePicker } from "../ui/date-picker.tsx";
import { Switch } from "../ui/switch.tsx";
import {
  controlClass,
  LinkPicker,
  linkLabel,
  smallButtonClass,
  useLinkTargets,
} from "./link-picker.tsx";
import { inferType, isTextValue, isWikilink } from "./values.ts";

export interface EditorProps {
  name: string;
  def?: FieldDef;
  value: FieldValue | undefined;
  /** The value changed in the control; nothing is saved yet. */
  onChange: (value: WritableValue) => void;
  /** The user finished: blur or Enter on text, any change on a discrete control. */
  onCommit: (value: WritableValue) => void;
  onStartEditing?: () => void;
  invalid?: boolean;
}

type InputKind = "text" | "number" | "date";

function parseInput(kind: InputKind, text: string): WritableValue | undefined {
  if (text.trim() === "") return null;

  if (kind === "number") {
    const parsed = Number(text);

    return Number.isFinite(parsed) ? parsed : undefined;
  }

  return text;
}

function InputEditor({
  name,
  kind,
  value,
  onChange,
  onCommit,
  onStartEditing,
  invalid,
}: EditorProps & { kind: InputKind }) {
  const external = fieldText(value);
  const [seen, setSeen] = useState(external);
  const [text, setText] = useState(external);
  const sent = useRef<string | null>(null);
  const baseline = useRef(external);
  const editing = useRef(false);

  if (seen !== external && !editing.current) {
    setSeen(external);
    setText(external);
  }

  function commit() {
    if (text === sent.current) return;

    const parsed = parseInput(kind, text);

    if (parsed === undefined) return;

    sent.current = text;
    onCommit(parsed);
    baseline.current = text;
    editing.current = false;
  }

  function keydown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      commit();
    } else if (event.key === "Escape") {
      setText(baseline.current);
      sent.current = null;
      editing.current = false;
    }
  }

  return (
    <input
      type="text"
      inputMode={kind === "number" ? "decimal" : undefined}
      aria-label={name}
      aria-invalid={invalid}
      className={controlClass}
      value={text}
      onFocus={() => {
        if (!editing.current) {
          baseline.current = external;
          editing.current = true;
          onStartEditing?.();
        }
      }}
      onChange={(event) => {
        const next = event.target.value;
        const parsed = parseInput(kind, next);

        setText(next);
        sent.current = null;

        if (parsed !== undefined) onChange(parsed);
      }}
      onBlur={commit}
      onKeyDown={keydown}
    />
  );
}

function EnumEditor({
  name,
  def,
  value,
  onChange,
  onCommit,
  onStartEditing,
  invalid,
}: EditorProps) {
  const current = fieldText(value);
  const options = def?.values ?? [];
  const all = current === "" || options.includes(current) ? options : [...options, current];

  return (
    <SelectField
      label={name}
      value={current}
      invalid={invalid}
      options={[
        { value: "", label: "Not set" },
        ...all.map((option) => ({ value: option, label: option })),
      ]}
      onChange={(selected) => {
        onStartEditing?.();
        const next = selected === "" ? null : selected;
        onChange(next);
        onCommit(next);
      }}
    />
  );
}

function BooleanEditor({ name, value, onChange, onCommit, onStartEditing }: EditorProps) {
  return (
    <label className="inline-flex min-h-11 min-w-11 items-center">
      <Switch
        aria-label={name}
        checked={value === true}
        onCheckedChange={(checked) => {
          onStartEditing?.();
          onChange(checked);
          onCommit(checked);
        }}
      />
    </label>
  );
}

function LinkEditor({ name, value, onChange, onCommit, onStartEditing }: EditorProps) {
  const targets = useLinkTargets();
  const current = isTextValue(value) ? value : "";
  const shown = linkLabel(current, targets);
  const [seen, setSeen] = useState(shown);
  const [text, setText] = useState(shown);

  if (seen !== shown) {
    setSeen(shown);
    setText(shown);
  }

  function cancel() {
    setText(shown);
  }

  return (
    <div className="flex items-center gap-2">
      <LinkPicker
        name={name}
        text={text}
        allowFree={false}
        onStartEditing={onStartEditing}
        onText={(next) => {
          setText(next);

          if (next.trim() === "") onChange(null);
        }}
        onPick={(raw) => {
          onChange(raw);
          onCommit(raw);
        }}
        onCancel={cancel}
      />
      {current !== "" && (
        <button
          type="button"
          className={smallButtonClass}
          aria-label={`Clear ${name}`}
          onClick={() => {
            onStartEditing?.();
            onChange(null);
            onCommit(null);
          }}
        >
          Clear
        </button>
      )}
    </div>
  );
}

function ListEditor({ name, value, onChange, onCommit, onStartEditing }: EditorProps) {
  const targets = useLinkTargets();
  const entries = Array.isArray(value) ? value : [];
  const links = entries.length > 0 && entries.every(isWikilink);
  const [text, setText] = useState("");

  function change(next: WritableValue) {
    onStartEditing?.();
    onChange(next);
    onCommit(next);
  }

  function add(raw: string) {
    if (raw.trim() !== "") change([...entries, raw.trim()]);

    setText("");
  }

  return (
    <div className="space-y-2">
      <ul className="flex flex-wrap gap-2" aria-label={`${name} entries`}>
        {entries.map((entry, index) => (
          <li
            key={`${index}:${entry}`}
            className="inline-flex items-center gap-1 rounded-full bg-secondary pl-3 text-sm"
          >
            <span>{isTextValue(entry) ? linkLabel(entry, targets) : String(entry)}</span>
            <button
              type="button"
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring "
              aria-label={`Remove ${isTextValue(entry) ? linkLabel(entry, targets) : String(entry)} from ${name}`}
              onClick={() => change(entries.filter((_, position) => position !== index))}
            >
              <span aria-hidden="true">×</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2">
        <LinkPicker
          name={`Add to ${name}`}
          text={text}
          allowFree={!links}
          placeholder="Add…"
          onStartEditing={onStartEditing}
          onText={setText}
          onPick={add}
          onCancel={() => setText("")}
        />
        <button
          type="button"
          className={smallButtonClass}
          aria-label={`Add entry to ${name}`}
          disabled={text.trim() === "" || links}
          onClick={() => add(text)}
        >
          Add
        </button>
      </div>
    </div>
  );
}

export function ValueEditor(props: EditorProps) {
  const type = props.def?.type ?? inferType(props.value);

  if (type === "boolean") return <BooleanEditor {...props} />;

  if (type === "enum") return <EnumEditor {...props} />;

  if (type === "link" || (type === "text" && isWikilink(props.value)))
    return <LinkEditor {...props} />;

  if (type === "list") return <ListEditor {...props} />;

  if (type === "number") return <InputEditor {...props} kind="number" />;

  if (type === "date")
    return (
      <DatePicker
        label={props.name}
        value={fieldText(props.value)}
        invalid={props.invalid}
        onStartEditing={props.onStartEditing}
        onChange={(value) => {
          props.onChange(value || null);
          props.onCommit(value || null);
        }}
      />
    );

  return <InputEditor {...props} kind="text" />;
}
