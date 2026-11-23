import { useEffect, useRef, useState, type ReactNode } from "react";
import { About } from "./About";
import { AppearanceSettings } from "./AppearanceSettings";
import { IconClose } from "./icons";
import { ModelSettings } from "./ModelSettings";
import { MyTemplatesSettings } from "./Templates";
import { MyWordsSettings } from "./Vocabulary";
import { IconButton } from "./ui";
import { T } from "../i18n";

// The settings window: sections on the left, the chosen one on the right.
// It stays mounted while closed, so a model download keeps going.

export type SettingsSection = "models" | "appearance" | "templates" | "words" | "about";
type SectionId = SettingsSection;

const SECTIONS: { id: SectionId; label: string }[] = [
  { id: "models", label: T.settings.models },
  { id: "appearance", label: T.settings.appearance },
  { id: "templates", label: T.settings.templates },
  { id: "words", label: T.settings.words },
  { id: "about", label: T.settings.about },
];

/** `at`: the section to show when it opens; the last one shown otherwise. */
export function Settings({ open, at, onClose, busy }: { open: boolean; at?: SettingsSection; onClose: () => void; busy: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [section, setSection] = useState<SectionId>("models");

  useEffect(() => {
    if (open && at) setSection(at);
  }, [open, at]);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const content: Record<SectionId, ReactNode> = {
    models: <ModelSettings active={open} />,
    appearance: <AppearanceSettings busy={busy} />,
    templates: <MyTemplatesSettings />,
    words: <MyWordsSettings />,
    about: <About />,
  };

  return (
    <dialog
      ref={dialog}
      aria-label={T.common.settings}
      onClose={onClose}
      // A click on the backdrop lands on the dialog itself.
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className="m-auto h-[min(640px,calc(100dvh-32px))] w-[min(780px,calc(100vw-32px))] overflow-hidden rounded-xl border border-line bg-pane p-0 text-fg shadow-[0_24px_64px_var(--shadow-pop)] backdrop:bg-black/55 backdrop:backdrop-blur-[2px] open:flex open:flex-col"
    >
      <div className="flex items-center justify-between border-b border-line-soft px-4 py-3">
        <h2 className="m-0 text-[14px] font-semibold tracking-[-0.015em]">{T.common.settings}</h2>
        <IconButton onClick={onClose} title={T.common.close} aria-label={T.common.close}>
          <IconClose size={14} />
        </IconButton>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[168px_minmax(0,1fr)] max-[600px]:grid-cols-1 max-[600px]:grid-rows-[auto_minmax(0,1fr)]">
        <nav className="flex flex-col gap-0.5 border-r border-line-soft p-2 max-[600px]:flex-row max-[600px]:overflow-x-auto max-[600px]:border-r-0 max-[600px]:border-b">
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              aria-current={s.id === section ? "page" : undefined}
              onClick={() => setSection(s.id)}
              className={`flex-none rounded-ui-sm border-0 px-2.5 py-1.5 text-left text-[12.5px] whitespace-nowrap transition-colors duration-120 ${
                s.id === section ? "bg-cini-wash text-fg" : "bg-transparent text-fg-2 hover:bg-raised hover:text-fg"
              }`}
            >
              {s.label}
            </button>
          ))}
        </nav>
        <div className="min-h-0 overflow-y-auto p-4 [scrollbar-color:var(--raised)_transparent] [scrollbar-width:thin]">
          {/* Every section stays mounted, so switching does not drop its state. */}
          {SECTIONS.map((s) => (
            <div key={s.id} hidden={s.id !== section}>
              {content[s.id]}
            </div>
          ))}
        </div>
      </div>
    </dialog>
  );
}
