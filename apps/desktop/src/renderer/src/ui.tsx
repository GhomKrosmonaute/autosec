import { type ReactNode, useEffect, useState } from "react";
import { useAction } from "./bridge";

export function Section({
  title,
  about,
  children,
}: {
  title: string;
  about?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section>
      <h2>{title}</h2>
      {about && <p className="about">{about}</p>}
      {children}
    </section>
  );
}

export function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => Promise<unknown>;
}) {
  const { busy, error, run } = useAction();
  return (
    <label className="row toggle">
      <span>
        {label}
        {hint && <small>{hint}</small>}
        {error && <small className="error">{error}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        aria-checked={checked}
        disabled={busy}
        onChange={(e) => void run(() => onChange(e.target.checked))}
      />
    </label>
  );
}

export function ActionButton({
  children,
  task,
  done,
  kind = "",
}: {
  children: ReactNode;
  task: () => Promise<unknown>;
  done?: string;
  kind?: "" | "primary" | "danger";
}) {
  const { busy, error, run } = useAction();
  const [ok, setOk] = useState(false);
  return (
    <span className="action">
      <button
        type="button"
        className={kind}
        disabled={busy}
        onClick={async () => {
          setOk(false);
          setOk(await run(task));
        }}
      >
        {children}
      </button>
      {error && (
        <span role="alert" className="error">
          {error}
        </span>
      )}
      {ok && done && (
        <span role="status" className="ok">
          {done}
        </span>
      )}
    </span>
  );
}

/** Saves when leaving the field, not on every key. */
export function TextField({
  label,
  hint,
  value,
  onSave,
  type = "text",
}: {
  label: string;
  hint?: string;
  value: string;
  onSave: (value: string) => Promise<unknown>;
  type?: string;
}) {
  const [draft, setDraft] = useState(value);
  const { error, run } = useAction();
  useEffect(() => setDraft(value), [value]);
  return (
    <label className="field">
      {label}
      <input
        type={type}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => draft !== value && void run(() => onSave(draft))}
      />
      {hint && <small>{hint}</small>}
      {error && <small className="error">{error}</small>}
    </label>
  );
}

export function PathList({
  paths,
  empty,
  onRemove,
}: {
  paths: string[];
  empty: string;
  onRemove: (path: string) => Promise<unknown>;
}) {
  if (!paths.length) return <p className="empty">{empty}</p>;
  return (
    <ul className="paths">
      {paths.map((p) => (
        <li key={p} className="row">
          <span className="path">{p}</span>
          <ActionButton task={() => onRemove(p)}>Retirer</ActionButton>
        </li>
      ))}
    </ul>
  );
}
