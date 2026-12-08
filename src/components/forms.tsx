"use client";

import { createContext, useContext, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { CheckCircle2, Loader2, Printer, TriangleAlert } from "lucide-react";
import { buttonClass, inputClass, selectClass, textareaClass } from "./ui";

export type ActionResult =
  | { ok: true; message?: string; redirectTo?: string; data?: unknown }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]>; data?: unknown };

type Ctx = { fieldErrors?: Record<string, string[]>; pending: boolean };
const FormCtx = createContext<Ctx>({ pending: false });

function newKey() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Submits to a Server Action without resetting the form, so entries survive
 * validation and save errors. A per-form idempotency key is sent with every
 * submission and only rotated after success, so a retry after a network error
 * or a double click cannot create a duplicate record.
 */
export function ActionForm({
  action,
  children,
  className,
  resetOnSuccess,
  confirmMessage,
  showSuccess = true,
  encType,
  "aria-label": ariaLabel,
}: {
  action: (fd: FormData) => Promise<ActionResult>;
  children: React.ReactNode;
  className?: string;
  resetOnSuccess?: boolean;
  confirmMessage?: string;
  showSuccess?: boolean;
  encType?: string;
  "aria-label"?: string;
}) {
  const [state, setState] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  const [key, setKey] = useState(newKey);
  const router = useRouter();
  const ref = useRef<HTMLFormElement>(null);
  const inFlight = useRef(false);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (inFlight.current) return;
    if (confirmMessage && !window.confirm(confirmMessage)) return;
    // include the clicked submit button (e.g. "Save draft" vs "Save & finalize")
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const fd = new FormData(e.currentTarget, submitter ?? undefined);
    fd.set("idempotencyKey", key);
    inFlight.current = true;
    startTransition(async () => {
      try {
        const res = await action(fd);
        setState(res);
        if (res.ok) {
          setKey(newKey());
          if (resetOnSuccess) ref.current?.reset();
          if (res.redirectTo) router.push(res.redirectTo);
          else router.refresh();
        }
      } catch {
        setState({ ok: false, error: "The server could not be reached. Your entries are kept — try again." });
      } finally {
        inFlight.current = false;
      }
    });
  }

  return (
    <FormCtx.Provider value={{ fieldErrors: state && !state.ok ? state.fieldErrors : undefined, pending }}>
      <form ref={ref} onSubmit={onSubmit} className={className} noValidate encType={encType} aria-label={ariaLabel} aria-busy={pending}>
        {children}
        <FormMessage state={state} showSuccess={showSuccess} />
      </form>
    </FormCtx.Provider>
  );
}

function FormMessage({ state, showSuccess }: { state: ActionResult | null; showSuccess: boolean }) {
  if (!state) return <div aria-live="polite" className="sr-only" />;
  if (!state.ok)
    return (
      <div role="alert" className="mt-3 flex gap-2 rounded-md border border-brick-200 bg-brick-50 px-3 py-2 text-sm text-brick-800">
        <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>{state.error}</span>
      </div>
    );
  if (!showSuccess || !state.message) return <div aria-live="polite" className="sr-only" />;
  return (
    <div role="status" className="mt-3 flex gap-2 rounded-md border border-spruce-200 bg-spruce-50 px-3 py-2 text-sm text-spruce-800">
      <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span className="whitespace-pre-line break-words">{state.message}</span>
    </div>
  );
}

function useFieldError(name: string) {
  const { fieldErrors } = useContext(FormCtx);
  const base = name.replace(/\[\]$/, "");
  return fieldErrors?.[base]?.[0] ?? fieldErrors?.[name]?.[0];
}

function FieldShell({
  id,
  label,
  hint,
  error,
  required,
  children,
  className,
}: {
  id: string;
  label: React.ReactNode;
  hint?: React.ReactNode;
  error?: string;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={clsx("flex flex-col gap-1", className)}>
      <label htmlFor={id} className="text-[0.8rem] font-medium text-ink-soft">
        {label}
        {required && (
          <span className="text-brick-600" aria-hidden>
            {" "}
            *
          </span>
        )}
      </label>
      {children}
      {hint && !error && (
        <p id={`${id}-hint`} className="text-xs text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-err`} className="text-xs font-medium text-brick-600">
          {error}
        </p>
      )}
    </div>
  );
}

type InputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, "name"> & {
  name: string;
  label: React.ReactNode;
  hint?: React.ReactNode;
  wrapperClassName?: string;
};

export function TextField({ name, label, hint, required, wrapperClassName, className, ...rest }: InputProps) {
  const id = useId();
  const error = useFieldError(name);
  return (
    <FieldShell id={id} label={label} hint={hint} error={error} required={required} className={wrapperClassName}>
      <input
        id={id}
        name={name}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-err` : hint ? `${id}-hint` : undefined}
        className={clsx(inputClass, className)}
        {...rest}
      />
    </FieldShell>
  );
}

export function SelectField({
  name,
  label,
  hint,
  required,
  options,
  placeholder,
  wrapperClassName,
  ...rest
}: Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "name"> & {
  name: string;
  label: React.ReactNode;
  hint?: React.ReactNode;
  options: { value: string; label: string; disabled?: boolean }[];
  placeholder?: string;
  wrapperClassName?: string;
}) {
  const id = useId();
  const error = useFieldError(name);
  return (
    <FieldShell id={id} label={label} hint={hint} error={error} required={required} className={wrapperClassName}>
      <select
        id={id}
        name={name}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-err` : hint ? `${id}-hint` : undefined}
        className={selectClass}
        {...rest}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
    </FieldShell>
  );
}

export function TextAreaField({
  name,
  label,
  hint,
  required,
  wrapperClassName,
  ...rest
}: Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "name"> & { name: string; label: React.ReactNode; hint?: React.ReactNode; wrapperClassName?: string }) {
  const id = useId();
  const error = useFieldError(name);
  return (
    <FieldShell id={id} label={label} hint={hint} error={error} required={required} className={wrapperClassName}>
      <textarea
        id={id}
        name={name}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-err` : hint ? `${id}-hint` : undefined}
        className={textareaClass}
        rows={rest.rows ?? 3}
        {...rest}
      />
    </FieldShell>
  );
}

export function CheckboxField({ name, label, defaultChecked, value = "on" }: { name: string; label: React.ReactNode; defaultChecked?: boolean; value?: string }) {
  const id = useId();
  return (
    <label htmlFor={id} className="inline-flex items-center gap-2 text-sm text-ink">
      <input id={id} type="checkbox" name={name} value={value} defaultChecked={defaultChecked} className="size-4 accent-spruce-600" />
      {label}
    </label>
  );
}

export function FieldError({ name }: { name: string }) {
  const error = useFieldError(name);
  return error ? <p className="text-xs font-medium text-brick-600">{error}</p> : null;
}

export function SubmitButton({
  children,
  variant = "primary",
  size = "md",
  pendingLabel,
  className,
  name,
  value,
}: {
  children: React.ReactNode;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  pendingLabel?: string;
  className?: string;
  name?: string;
  value?: string;
}) {
  const { pending } = useContext(FormCtx);
  return (
    <button type="submit" disabled={pending} name={name} value={value} className={buttonClass(variant, size, className)}>
      {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {pending ? pendingLabel ?? "Saving…" : children}
    </button>
  );
}

export function PrintButton({ label = "Print" }: { label?: string }) {
  return (
    <button type="button" onClick={() => window.print()} className={buttonClass("secondary", "md", "no-print")}>
      <Printer className="size-4" aria-hidden /> {label}
    </button>
  );
}

/** One-click action (e.g. "Start consultation") with pending state and inline feedback. */
export function ActionButton({
  action,
  children,
  variant = "secondary",
  size = "sm",
  confirmMessage,
  hidden,
  pendingLabel,
}: {
  action: (fd: FormData) => Promise<ActionResult>;
  children: React.ReactNode;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  confirmMessage?: string;
  hidden?: Record<string, string>;
  pendingLabel?: string;
}) {
  return (
    <ActionForm action={action} confirmMessage={confirmMessage} className="inline-block" showSuccess={false}>
      {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <SubmitButton variant={variant} size={size} pendingLabel={pendingLabel ?? "Working…"}>
        {children}
      </SubmitButton>
    </ActionForm>
  );
}
