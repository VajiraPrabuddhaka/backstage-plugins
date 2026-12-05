import { Fragment } from 'react';

/**
 * Text with a soft line break after each `/`, so a long repository path or
 * image reference wraps between its segments rather than inside a word.
 */
export function BreakableText({ text }: { text: string }) {
  const parts = text.split('/');
  return (
    <>
      {parts.map((part, i) => (
        // The parts of one string never reorder, so their index is stable.
        <Fragment key={i}>
          {part}
          {i < parts.length - 1 && (
            <>
              /<wbr />
            </>
          )}
        </Fragment>
      ))}
    </>
  );
}
