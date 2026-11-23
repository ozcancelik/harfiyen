import { Fragment, type ReactNode } from "react";

/** A string with **bold** parts (keys, button names) as JSX; the dictionaries keep the markup plain. */
export function rich(text: string): ReactNode {
  return text.split(/\*\*(.+?)\*\*/).map((part, i) => (i % 2 ? <b key={i}>{part}</b> : <Fragment key={i}>{part}</Fragment>));
}
