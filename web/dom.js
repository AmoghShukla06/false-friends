// The one way the page builds elements. Text always goes in as textContent, never
// as HTML, so a pattern or a schema can never inject markup into the page.

/** An element with an optional class and text. */
export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
