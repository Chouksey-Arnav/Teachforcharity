import { Fragment } from "react";
import m from "./motion.module.css";

/**
 * A headline whose words swing up into place one after another. Plain CSS on server-rendered text, so it needs no
 * script and is never stuck invisible. The label keeps it one sentence for screen readers.
 */
export function TiltWords({ text, em, className }: { text: string; em: string; className?: string }) {
  const plain = text.split(" ");
  const words = (list: string[], from: number) =>
    list.map((word, i) => (
      <Fragment key={i}>
        {i > 0 && " "}
        <span className={m.word} style={{ "--i": from + i } as React.CSSProperties}>
          {word}
        </span>
      </Fragment>
    ));
  return (
    <h1 className={className} aria-label={`${text} ${em}`}>
      {words(plain, 0)} <em>{words(em.split(" "), plain.length)}</em>
    </h1>
  );
}
