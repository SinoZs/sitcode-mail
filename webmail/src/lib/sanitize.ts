import sanitizeHtml from "sanitize-html";

export type SanitizeEmailResult = {
  html: string;
  blockedExternalImages: number;
};

/**
 * Bereinigt HTML-E-Mails gegen XSS und blockiert standardmäßig externe Tracking-Bilder.
 */
export function sanitizeEmailHtml(
  rawHtml: string,
  options: { allowExternalImages?: boolean } = {},
): SanitizeEmailResult {
  const allowExternal = options.allowExternalImages === true;
  let blockedExternalImages = 0;

  const clean = sanitizeHtml(rawHtml, {
    allowedTags: [
      "a",
      "abbr",
      "b",
      "blockquote",
      "br",
      "caption",
      "code",
      "col",
      "colgroup",
      "dd",
      "del",
      "div",
      "dl",
      "dt",
      "em",
      "figcaption",
      "figure",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "hr",
      "i",
      "img",
      "ins",
      "li",
      "mark",
      "ol",
      "p",
      "pre",
      "q",
      "s",
      "small",
      "span",
      "strong",
      "sub",
      "sup",
      "table",
      "tbody",
      "td",
      "tfoot",
      "th",
      "thead",
      "tr",
      "u",
      "ul",
    ],
    allowedAttributes: {
      a: ["href", "title", "target", "rel"],
      img: ["src", "alt", "title", "width", "height", "loading", "referrerpolicy", "data-blocked-src"],
      td: ["colspan", "rowspan", "align", "valign"],
      th: ["colspan", "rowspan", "align", "valign"],
      table: ["align", "width", "cellpadding", "cellspacing"],
      ol: ["start", "reversed"],
      li: ["value"],
      "*": ["dir", "lang"],
    },
    allowedSchemes: ["http", "https", "mailto", "tel", "data", "cid"],
    allowedSchemesByTag: {
      img: ["http", "https", "data", "cid"],
      a: ["http", "https", "mailto", "tel"],
    },
    disallowedTagsMode: "discard",
    transformTags: {
      a: (_tagName, attribs) => ({
        tagName: "a",
        attribs: {
          ...attribs,
          target: "_blank",
          rel: "noopener noreferrer nofollow",
        },
      }),
      img: (_tagName, attribs): sanitizeHtml.Tag => {
        const src = (attribs.src || "").trim();
        const isExternal = /^https?:\/\//i.test(src);
        if (isExternal && !allowExternal) {
          blockedExternalImages += 1;
          return {
            tagName: "span",
            attribs: {
              "data-blocked-src": src,
              class:
                "inline-flex items-center gap-1 rounded border border-line bg-bg-2 px-2 py-0.5 text-xs font-mono text-muted",
            },
            text: `[Externes Bild blockiert${attribs.alt ? `: ${attribs.alt}` : ""}]`,
          };
        }
        // Data-URIs nur für sichere Rasterbilder erlauben (kein SVG-XSS)
        if (/^data:/i.test(src) && !/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(src)) {
          return {
            tagName: "span",
            attribs: {},
            text: "[Unsicheres Bild entfernt]",
          };
        }
        return {
          tagName: "img",
          attribs: {
            ...attribs,
            loading: "lazy",
            referrerpolicy: "no-referrer",
          },
        };
      },
    },
  });

  return { html: clean, blockedExternalImages };
}

/**
 * Bereinigt benutzererstelltes Rich-Text-HTML (Composer / Signatur).
 */
export function sanitizeOutgoingHtml(rawHtml: string): string {
  return sanitizeHtml(rawHtml, {
    allowedTags: [
      "a",
      "b",
      "blockquote",
      "br",
      "code",
      "div",
      "em",
      "h1",
      "h2",
      "h3",
      "hr",
      "i",
      "li",
      "ol",
      "p",
      "pre",
      "s",
      "span",
      "strong",
      "u",
      "ul",
    ],
    allowedAttributes: {
      a: ["href", "title", "target", "rel"],
      ol: ["start", "reversed"],
      li: ["value"],
    },
    allowedSchemes: ["http", "https", "mailto", "tel"],
    transformTags: {
      a: (_tagName, attribs) => ({
        tagName: "a",
        attribs: {
          ...attribs,
          target: "_blank",
          rel: "noopener noreferrer",
        },
      }),
    },
  });
}

function countDirectListItems(html: string, startIndex: number): number {
  const tagRegex = /<(\/?)(ol|ul|li)\b[^>]*>/gi;
  tagRegex.lastIndex = startIndex;
  let depth = 0;
  let count = 0;
  let m: RegExpExecArray | null;
  while ((m = tagRegex.exec(html)) !== null) {
    const isClosing = m[1] === "/";
    const tag = m[2].toLowerCase();
    if (tag === "ol" || tag === "ul") {
      if (isClosing) {
        if (depth === 0) break;
        depth -= 1;
      } else {
        depth += 1;
      }
    } else if (!isClosing && depth === 0) {
      count += 1;
    }
  }
  return count;
}

export function htmlToPlainText(html: string): string {
  const listStack: Array<{ type: "ol" | "ul"; counter: number; step: number }> = [];

  const withLists = html.replace(
    /<(\/?)(ol|ul|li)\b([^>]*)>/gi,
    (match, closing: string, rawTag: string, attrs: string, offset: number, full: string) => {
      const tag = rawTag.toLowerCase();
      const isClosing = closing === "/";

      if (tag === "ol") {
        if (isClosing) {
          if (listStack.length > 0) listStack.pop();
          if (listStack.length === 0) return "\n";
          const rest = full.slice(offset + match.length);
          return /^\s*(?:<\/li>|<(?:li|ol|ul)\b)/i.test(rest) ? "" : `\n${"  ".repeat(listStack.length - 1)}`;
        }
        const startMatch = attrs.match(/\bstart\s*=\s*(?:"(-?\d+)"|'(-?\d+)'|(-?\d+))/i);
        const reversed = /\breversed\b/i.test(attrs);
        let startNum: number;
        if (startMatch) {
          const parsed = Number.parseInt(startMatch[1] ?? startMatch[2] ?? startMatch[3], 10);
          startNum = Number.isFinite(parsed) ? parsed : 1;
        } else if (reversed) {
          startNum = Math.max(1, countDirectListItems(full, offset + match.length));
        } else {
          startNum = 1;
        }
        listStack.push({
          type: "ol",
          counter: startNum,
          step: reversed ? -1 : 1,
        });
        return "";
      }

      if (tag === "ul") {
        if (isClosing) {
          if (listStack.length > 0) listStack.pop();
          if (listStack.length === 0) return "\n";
          const rest = full.slice(offset + match.length);
          return /^\s*(?:<\/li>|<(?:li|ol|ul)\b)/i.test(rest) ? "" : `\n${"  ".repeat(listStack.length - 1)}`;
        }
        listStack.push({ type: "ul", counter: 0, step: 1 });
        return "";
      }

      // li
      if (isClosing) {
        return "";
      }
      const indent = "  ".repeat(Math.max(0, listStack.length - 1));
      const current = listStack[listStack.length - 1];
      if (current?.type === "ol") {
        const valMatch = attrs.match(/\bvalue\s*=\s*(?:"(-?\d+)"|'(-?\d+)'|(-?\d+))/i);
        if (valMatch) {
          const parsed = Number.parseInt(valMatch[1] ?? valMatch[2] ?? valMatch[3], 10);
          if (Number.isFinite(parsed)) {
            current.counter = parsed;
          }
        }
        const marker = `${indent}${current.counter}. `;
        current.counter += current.step;
        return `\n${marker}`;
      }
      return `\n${indent}- `;
    },
  );

  return withLists
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|blockquote|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
