import "@testing-library/jest-dom/vitest";

// jsdom has no layout: the note editor asks for element rects when it scrolls to the cursor.
const noRects = () => [] as unknown as DOMRectList;
for (const proto of [globalThis.Range?.prototype, globalThis.Element?.prototype, globalThis.Text?.prototype] as unknown as Array<{ getClientRects?: () => DOMRectList } | undefined>) {
  if (proto && !proto.getClientRects) proto.getClientRects = noRects;
}
for (const proto of [globalThis.Range?.prototype, globalThis.Text?.prototype] as unknown as Array<{ getBoundingClientRect?: () => DOMRect } | undefined>) {
  if (proto && !proto.getBoundingClientRect) proto.getBoundingClientRect = () => ({ x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}) });
}
