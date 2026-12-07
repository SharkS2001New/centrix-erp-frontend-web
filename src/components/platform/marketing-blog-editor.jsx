"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, apiUpload } from "@/lib/api";
import { notifyError } from "@/lib/notify";

const TOOLS = [
  { cmd: "bold", label: "B", title: "Bold" },
  { cmd: "italic", label: "I", title: "Italic" },
  { cmd: "underline", label: "U", title: "Underline" },
  { cmd: "insertUnorderedList", label: "• List", title: "Bullet list" },
  { cmd: "insertOrderedList", label: "1. List", title: "Numbered list" },
  { cmd: "formatBlock", arg: "h2", label: "H2", title: "Heading" },
  { cmd: "formatBlock", arg: "p", label: "P", title: "Paragraph" },
];

const ALLOWED_BLOG_TAGS = new Set([
  "p",
  "br",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "ul",
  "ol",
  "li",
  "a",
  "img",
  "blockquote",
  "pre",
  "code",
  "figure",
  "figcaption",
  "hr",
  "span",
  "table",
  "caption",
  "colgroup",
  "col",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
]);

const GLOBAL_ALLOWED_ATTRS = new Set(["style", "title", "lang", "dir"]);

function isSafeHref(value) {
  const scheme = value.match(/^([a-z][a-z0-9+.-]*):/i)?.[1]?.toLowerCase();
  return !scheme || ["http", "https", "mailto", "tel"].includes(scheme);
}

function isSafeImageSrc(value) {
  const scheme = value.match(/^([a-z][a-z0-9+.-]*):/i)?.[1]?.toLowerCase();
  return (
    !scheme ||
    ["http", "https"].includes(scheme) ||
    /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(value)
  );
}

function sanitizeEditorHtml(html) {
  const parsed = new DOMParser().parseFromString(String(html || ""), "text/html");
  parsed
    .querySelectorAll("script,style,iframe,object,embed,svg,math,meta,base,link,form,input,button,textarea,select")
    .forEach((node) => node.remove());

  const walk = (parent) => {
    for (const child of [...parent.childNodes]) {
      if (child.nodeType === Node.COMMENT_NODE) {
        child.remove();
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const tag = child.tagName.toLowerCase();
      if (!ALLOWED_BLOG_TAGS.has(tag)) {
        walk(child);
        while (child.firstChild) parent.insertBefore(child.firstChild, child);
        child.remove();
        continue;
      }

      for (const attribute of [...child.attributes]) {
        const name = attribute.name.toLowerCase();
        const value = attribute.value.trim();
        if (name.startsWith("on") || name === "formaction" || name === "xlink:href") {
          child.removeAttribute(attribute.name);
          continue;
        }
        if (name === "style" && /url\s*\(|expression\s*\(|@import|javascript:/i.test(value)) {
          child.removeAttribute(attribute.name);
          continue;
        }

        const tagAttrs = new Set(GLOBAL_ALLOWED_ATTRS);
        if (tag === "a") {
          tagAttrs.add("href");
          tagAttrs.add("target");
          tagAttrs.add("rel");
        } else if (tag === "img") {
          tagAttrs.add("src");
          tagAttrs.add("alt");
          tagAttrs.add("width");
          tagAttrs.add("height");
          tagAttrs.add("loading");
          tagAttrs.add("decoding");
        } else if (tag === "td" || tag === "th") {
          tagAttrs.add("colspan");
          tagAttrs.add("rowspan");
        } else if (tag === "col") {
          tagAttrs.add("span");
        }

        if (!tagAttrs.has(name)) {
          child.removeAttribute(attribute.name);
          continue;
        }
        if (name === "href" && !isSafeHref(value)) {
          child.removeAttribute(attribute.name);
          continue;
        }
        if (name === "src" && !isSafeImageSrc(value)) {
          child.removeAttribute(attribute.name);
          continue;
        }
        if (name === "target" && value !== "_blank") {
          child.removeAttribute(attribute.name);
          continue;
        }
        if (name === "rel" && tag === "a") {
          child.setAttribute("rel", "noopener noreferrer");
        }
      }

      if (tag === "a" && child.getAttribute("target") === "_blank") {
        child.setAttribute("rel", "noopener noreferrer");
      }

      walk(child);
    }
  };

  walk(parsed.body);
  return parsed.body.innerHTML;
}

/**
 * Pitch Predictions–style blog editor: toolbar + image upload into HTML body.
 */
export function MarketingBlogEditor({ value, onChange, disabled = false }) {
  const ref = useRef(null);
  const fileRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  /** True while we push an editor change up — skips the next value→DOM sync. */
  const syncing = useRef(false);
  /** Last HTML we emitted or applied from props (already sanitized). */
  const lastValueRef = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    if (syncing.current) {
      syncing.current = false;
      return;
    }

    const incoming = value || "";
    if (incoming === lastValueRef.current) return;

    const next = sanitizeEditorHtml(incoming);
    lastValueRef.current = next;
    if (el.innerHTML !== next) {
      el.innerHTML = next;
    }
  }, [value]);

  const emit = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const clean = sanitizeEditorHtml(el.innerHTML);
    if (el.innerHTML !== clean) {
      el.innerHTML = clean;
    }
    if (clean === lastValueRef.current) return;
    lastValueRef.current = clean;
    syncing.current = true;
    onChange(clean);
  }, [onChange]);

  function run(cmd, arg) {
    if (disabled) return;
    ref.current?.focus();
    document.execCommand(cmd, false, arg ?? null);
    emit();
  }

  function insertLink() {
    if (disabled) return;
    const url = window.prompt("Link URL");
    if (!url) return;
    run("createLink", url);
  }

  async function onPickImage(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || disabled) return;
    setUploading(true);
    try {
      const res = await apiUpload("/admin/marketing-blogs/upload-image", file, "image", {
        preset: "photo",
      });
      const url = res?.url;
      if (!url) throw new Error("Upload did not return a URL.");
      ref.current?.focus();
      document.execCommand("insertImage", false, url);
      ref.current?.querySelectorAll("img").forEach((img) => {
        if (img.getAttribute("src") !== url) return;
        img.setAttribute("loading", "lazy");
        img.setAttribute("decoding", "async");
        img.style.maxWidth = "100%";
        img.style.height = "auto";
      });
      emit();
    } catch (err) {
      notifyError(err instanceof ApiError ? err.message : "Image upload failed.");
    } finally {
      setUploading(false);
    }
  }

  function onPaste(event) {
    const html = event.clipboardData?.getData("text/html");
    if (!html) return;

    event.preventDefault();
    ref.current?.focus();
    document.execCommand("insertHTML", false, sanitizeEditorHtml(html));
    emit();
  }

  return (
    <div className="overflow-hidden rounded-xl border border-[var(--theme-border)] bg-[var(--theme-surface)]">
      <div className="flex flex-wrap items-center gap-1 border-b border-[var(--theme-border)] bg-[var(--theme-surface-subtle)] px-2 py-1.5">
        {TOOLS.map((tool) => (
          <button
            key={`${tool.cmd}-${tool.arg || tool.label}`}
            type="button"
            title={tool.title}
            disabled={disabled}
            className="rounded-md px-2 py-1 text-xs font-semibold text-[var(--theme-text)] hover:bg-[var(--theme-surface)] disabled:opacity-50"
            onClick={() => run(tool.cmd, tool.arg)}
          >
            {tool.label}
          </button>
        ))}
        <button
          type="button"
          title="Insert link"
          disabled={disabled}
          className="rounded-md px-2 py-1 text-xs font-semibold text-[var(--theme-text)] hover:bg-[var(--theme-surface)] disabled:opacity-50"
          onClick={insertLink}
        >
          Link
        </button>
        <button
          type="button"
          title="Insert image"
          disabled={disabled || uploading}
          className="rounded-md bg-[var(--theme-primary)] px-2.5 py-1 text-xs font-semibold text-[var(--theme-primary-fg)] disabled:opacity-50"
          onClick={() => fileRef.current?.click()}
        >
          {uploading ? "Uploading…" : "Image"}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(event) => void onPickImage(event)}
        />
      </div>
      <div
        ref={ref}
        contentEditable={!disabled}
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label="Blog body"
        className="marketing-blog-editor min-h-[280px] px-3 py-3 text-sm leading-6 text-[var(--theme-text)] outline-none prose-img:max-w-full [&_img]:my-3 [&_img]:h-auto [&_img]:max-w-full [&_img]:rounded-lg"
        onInput={emit}
        onBlur={emit}
        onPaste={onPaste}
      />
    </div>
  );
}

export function MarketingBlogWordImportButton({ onImport, disabled = false }) {
  const documentRef = useRef(null);
  const [importing, setImporting] = useState(false);

  async function onImportDocument(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || disabled) return;
    if (!file.name.toLowerCase().endsWith(".docx")) {
      notifyError("Choose a Word document (.docx).");
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      notifyError("Word documents must be 20 MB or smaller.");
      return;
    }

    setImporting(true);
    try {
      const mammoth = await import("mammoth/mammoth.browser.js");
      const result = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() });
      const html = sanitizeEditorHtml(result.value);
      const parsed = new DOMParser().parseFromString(html, "text/html");
      const images = [...parsed.querySelectorAll("img[src^='data:image/']")];
      if (images.length > 20) {
        throw new Error("A Word document can contain up to 20 embedded images.");
      }

      for (const [index, image] of images.entries()) {
        const response = await fetch(image.src);
        if (!response.ok) throw new Error("Could not read an embedded image.");
        const blob = await response.blob();
        if (blob.size > 12 * 1024 * 1024) {
          throw new Error("Embedded images must be 12 MB or smaller.");
        }
        const extension = blob.type.split("/")[1]?.replace("jpeg", "jpg") || "png";
        const imageFile = new File([blob], `word-image-${index + 1}.${extension}`, {
          type: blob.type,
        });
        const uploaded = await apiUpload(
          "/admin/marketing-blogs/upload-image",
          imageFile,
          "image",
          { preset: "photo" },
        );
        if (!uploaded?.url) throw new Error("Image upload did not return a URL.");
        image.src = uploaded.url;
      }

      const body = parsed.body.innerHTML.trim();
      if (!body) throw new Error("No article content could be read from this document.");
      if (body.length > 500000) {
        throw new Error("The converted article is too large to save (maximum 500 KB).");
      }
      onImport(body);
    } catch (err) {
      notifyError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Could not import this Word document.",
      );
    } finally {
      setImporting(false);
    }
  }

  return (
    <>
      <button
        type="button"
        title="Import a Word document"
        disabled={disabled || importing}
        className="theme-primary-btn rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50"
        onClick={() => documentRef.current?.click()}
      >
        {importing ? "Importing…" : "Import"}
      </button>
      <input
        ref={documentRef}
        type="file"
        accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        className="hidden"
        onChange={(event) => void onImportDocument(event)}
      />
    </>
  );
}
