import React, {
  useEffect,
  useRef,
  useState,
  useImperativeHandle,
  forwardRef,
  useCallback,
} from "react";
import { documentStore } from "./documentStore";
import "./DocumentEditor.css";

export interface EditorCommands {
  // Text formatting
  toggleBold: () => void;
  toggleItalic: () => void;
  toggleUnderline: () => void;
  toggleStrikethrough: () => void;

  // Lists
  toggleBulletList: () => void;
  toggleOrderedList: () => void;
  toggleTaskList: () => void;

  // Block formatting
  toggleBlockquote: () => void;
  toggleCode: () => void;

  // Alignment
  alignLeft: () => void;
  alignCenter: () => void;
  alignRight: () => void;
  alignJustify: () => void;

  // Indentation
  indent: () => void;
  outdent: () => void;

  // Font controls
  setFontFamily: (font: string) => void;
  setFontSize: (size: string) => void;

  // Insert
  insertLink: () => void;
  insertHorizontalRule: () => void;
  insertTable: () => void;
  insertImage: () => void;
  insertCodeBlock: () => void;

  // History
  undo: () => void;
  redo: () => void;

  // Content
  setContent: (content: string) => void;
  getContent: () => string;

  // View toggle
  toggleSource: () => void;
  isSourceView: () => boolean;
}

interface DocumentEditorProps {
  onContentChange?: (content: string) => void;
  onReady?: () => void;
}

// Convert HTML to basic markdown for source view
function htmlToMarkdown(html: string): string {
  const temp = document.createElement("div");
  temp.innerHTML = html;

  let markdown = "";

  function processNode(node: Node): string {
    if (node.nodeType === Node.TEXT_NODE) {
      return node.textContent || "";
    }

    if (node.nodeType !== Node.ELEMENT_NODE) {
      return "";
    }

    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    const children = Array.from(el.childNodes).map(processNode).join("");

    switch (tag) {
      case "h1":
        return `# ${children}\n\n`;
      case "h2":
        return `## ${children}\n\n`;
      case "h3":
        return `### ${children}\n\n`;
      case "h4":
        return `#### ${children}\n\n`;
      case "p":
        return `${children}\n\n`;
      case "strong":
      case "b":
        return `**${children}**`;
      case "em":
      case "i":
        return `*${children}*`;
      case "u":
        return `<u>${children}</u>`;
      case "s":
      case "del":
        return `~~${children}~~`;
      case "a":
        return `[${children}](${el.getAttribute("href") || ""})`;
      case "code":
        return `\`${children}\``;
      case "pre":
        return `\`\`\`\n${children}\n\`\`\`\n\n`;
      case "blockquote":
        return `> ${children}\n`;
      case "ul":
        return children;
      case "ol":
        return children;
      case "li":
        return `- ${children}\n`;
      case "hr":
        return `---\n\n`;
      case "br":
        return "\n";
      case "div":
        return `${children}\n`;
      default:
        return children;
    }
  }

  markdown = processNode(temp);
  return markdown.replace(/\n{3,}/g, "\n\n").trim();
}

// Convert markdown to HTML for preview
function markdownToHtml(md: string): string {
  let html = md
    // Escape HTML first
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    // Headers
    .replace(/^#### (.*$)/gim, "<h4>$1</h4>")
    .replace(/^### (.*$)/gim, "<h3>$1</h3>")
    .replace(/^## (.*$)/gim, "<h2>$1</h2>")
    .replace(/^# (.*$)/gim, "<h1>$1</h1>")
    // Bold & Italic
    .replace(/\*\*\*(.*?)\*\*\*/g, "<strong><em>$1</em></strong>")
    .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.*?)\*/g, "<em>$1</em>")
    .replace(/~~(.*?)~~/g, "<del>$1</del>")
    // Code
    .replace(
      /```(\w*)\n([\s\S]*?)```/g,
      '<pre><code class="language-$1">$2</code></pre>',
    )
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    // Links & Images
    .replace(/!\[(.*?)\]\((.*?)\)/g, '<img alt="$1" src="$2" />')
    .replace(
      /\[(.*?)\]\((.*?)\)/g,
      '<a href="$2" target="_blank" rel="noopener">$1</a>',
    )
    // Lists
    .replace(
      /^\s*- \[(x|X)\] (.*$)/gim,
      '<li class="task-done"><input type="checkbox" checked disabled /> $2</li>',
    )
    .replace(
      /^\s*- \[ \] (.*$)/gim,
      '<li class="task"><input type="checkbox" disabled /> $1</li>',
    )
    .replace(/^\s*[-*] (.*$)/gim, "<li>$1</li>")
    .replace(/^\s*\d+\. (.*$)/gim, '<li class="ordered">$1</li>')
    // Blockquotes
    .replace(/^> (.*$)/gim, "<blockquote>$1</blockquote>")
    // Horizontal rules
    .replace(/^---$/gim, "<hr />")
    .replace(/^\*\*\*$/gim, "<hr />")
    // Paragraphs
    .replace(/\n\n/g, "</p><p>")
    .replace(/\n/g, "<br />");

  // Wrap consecutive list items
  html = html.replace(/(<li>[^<]*<\/li>)+/g, "<ul>$&</ul>");
  html = html.replace(/(<li class="ordered">[^<]*<\/li>)+/g, "<ol>$&</ol>");
  html = html.replace(
    /(<li class="task(?:-done)?">[^<]*<\/li>)+/g,
    '<ul class="task-list">$&</ul>',
  );

  // Wrap in paragraph if not already structured
  if (!html.startsWith("<")) {
    html = `<p>${html}</p>`;
  }

  return html;
}

export const DocumentEditor = forwardRef<EditorCommands, DocumentEditorProps>(
  function DocumentEditor({ onContentChange, onReady }, ref) {
    const editorRef = useRef<HTMLDivElement>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const [showSource, setShowSource] = useState(false);
    const [markdownContent, setMarkdownContent] = useState("");
    const initializedRef = useRef(false);

    // Initialize content
    useEffect(() => {
      if (!initializedRef.current && editorRef.current) {
        const stored = documentStore.getContent();
        if (stored) {
          // Check if content is HTML or markdown
          if (stored.startsWith("<") || stored.includes("</")) {
            editorRef.current.innerHTML = stored;
          } else {
            editorRef.current.innerHTML = markdownToHtml(stored);
          }
          setMarkdownContent(stored);
        }
        initializedRef.current = true;
      }
    }, []);

    // Notify parent when ready (after useImperativeHandle has run)
    useEffect(() => {
      // Small delay to ensure useImperativeHandle has completed
      const timer = setTimeout(() => onReady?.(), 10);
      return () => clearTimeout(timer);
    }, [onReady]);

    // Execute a formatting command
    const execCommand = useCallback(
      (command: string, value?: string) => {
        // Focus the editor first
        editorRef.current?.focus();

        // Execute the command
        document.execCommand(command, false, value);

        // Save changes
        if (editorRef.current) {
          const html = editorRef.current.innerHTML;
          documentStore.setContent(html);
          onContentChange?.(html);
        }
      },
      [onContentChange],
    );

    // Handle content changes in WYSIWYG mode
    const handleInput = useCallback(() => {
      if (editorRef.current) {
        const html = editorRef.current.innerHTML;
        documentStore.setContent(html);
        onContentChange?.(html);
      }
    }, [onContentChange]);

    // Handle paste - clean up pasted content
    const handlePaste = useCallback(
      (e: React.ClipboardEvent) => {
        e.preventDefault();

        // Get plain text or HTML
        const html = e.clipboardData.getData("text/html");
        const text = e.clipboardData.getData("text/plain");

        if (html) {
          // Clean up HTML - remove scripts, styles, and dangerous content
          const temp = document.createElement("div");
          temp.innerHTML = html;

          // Remove unwanted elements
          temp
            .querySelectorAll("script, style, meta, link")
            .forEach((el) => el.remove());

          // Insert cleaned HTML
          document.execCommand("insertHTML", false, temp.innerHTML);
        } else {
          // Insert plain text
          document.execCommand("insertText", false, text);
        }

        handleInput();
      },
      [handleInput],
    );

    // Toggle source view
    const toggleSource = useCallback(() => {
      if (showSource) {
        // Switching from source to WYSIWYG
        if (textareaRef.current && editorRef.current) {
          const md = textareaRef.current.value;
          editorRef.current.innerHTML = markdownToHtml(md);
          documentStore.setContent(editorRef.current.innerHTML);
        }
      } else {
        // Switching from WYSIWYG to source
        if (editorRef.current) {
          const html = editorRef.current.innerHTML;
          setMarkdownContent(htmlToMarkdown(html));
        }
      }
      setShowSource((prev) => !prev);
    }, [showSource]);

    // Handle source textarea changes
    const handleSourceChange = useCallback(
      (e: React.ChangeEvent<HTMLTextAreaElement>) => {
        setMarkdownContent(e.target.value);
      },
      [],
    );

    // Keyboard shortcuts in WYSIWYG mode
    const handleKeyDown = useCallback(
      (e: React.KeyboardEvent) => {
        // Tab key for indentation
        if (e.key === "Tab") {
          e.preventDefault();
          if (e.shiftKey) {
            // Shift+Tab: outdent
            execCommand("outdent");
          } else {
            // Tab: indent
            execCommand("indent");
          }
          return;
        }

        if (e.metaKey || e.ctrlKey) {
          switch (e.key.toLowerCase()) {
            case "b":
              e.preventDefault();
              execCommand("bold");
              break;
            case "i":
              e.preventDefault();
              execCommand("italic");
              break;
            case "u":
              e.preventDefault();
              execCommand("underline");
              break;
            case "k":
              e.preventDefault();
              const url = prompt("Enter URL:");
              if (url) execCommand("createLink", url);
              break;
            case "z":
              e.preventDefault();
              if (e.shiftKey) {
                execCommand("redo");
              } else {
                execCommand("undo");
              }
              break;
          }
        }
      },
      [execCommand],
    );

    // Expose editor commands
    useImperativeHandle(
      ref,
      () => ({
        // Text formatting
        toggleBold: () => execCommand("bold"),
        toggleItalic: () => execCommand("italic"),
        toggleUnderline: () => execCommand("underline"),
        toggleStrikethrough: () => execCommand("strikeThrough"),

        // Lists
        toggleBulletList: () => execCommand("insertUnorderedList"),
        toggleOrderedList: () => execCommand("insertOrderedList"),
        toggleTaskList: () => {
          // Insert a task list item
          execCommand(
            "insertHTML",
            '<ul class="task-list"><li><input type="checkbox" /> Task</li></ul>',
          );
        },

        // Block formatting
        toggleBlockquote: () => execCommand("formatBlock", "blockquote"),
        toggleCode: () => {
          const selection = window.getSelection();
          if (selection && selection.toString()) {
            execCommand("insertHTML", `<code>${selection.toString()}</code>`);
          }
        },

        // Alignment
        alignLeft: () => execCommand("justifyLeft"),
        alignCenter: () => execCommand("justifyCenter"),
        alignRight: () => execCommand("justifyRight"),
        alignJustify: () => execCommand("justifyFull"),

        // Indentation
        indent: () => execCommand("indent"),
        outdent: () => execCommand("outdent"),

        // Font controls
        setFontFamily: (font: string) => execCommand("fontName", font),
        setFontSize: (size: string) => execCommand("fontSize", size),

        // Insert
        insertLink: () => {
          const url = prompt("Enter URL:");
          if (url) execCommand("createLink", url);
        },
        insertHorizontalRule: () => execCommand("insertHorizontalRule"),
        insertTable: () => {
          const table = `
          <table>
            <tr><th>Header 1</th><th>Header 2</th><th>Header 3</th></tr>
            <tr><td>Cell 1</td><td>Cell 2</td><td>Cell 3</td></tr>
          </table>
        `;
          execCommand("insertHTML", table);
        },
        insertImage: () => {
          const url = prompt("Enter image URL:");
          if (url) execCommand("insertImage", url);
        },
        insertCodeBlock: () => {
          execCommand("insertHTML", "<pre><code>code here</code></pre>");
        },

        // History
        undo: () => execCommand("undo"),
        redo: () => execCommand("redo"),

        // Content
        setContent: (content: string) => {
          if (editorRef.current) {
            if (content.startsWith("<") || content.includes("</")) {
              editorRef.current.innerHTML = content;
            } else {
              editorRef.current.innerHTML = markdownToHtml(content);
            }
            documentStore.setContent(editorRef.current.innerHTML);
          }
        },
        getContent: () => editorRef.current?.innerHTML || "",

        // View toggle
        toggleSource,
        isSourceView: () => showSource,
      }),
      [execCommand, toggleSource, showSource],
    );

    return (
      <div className="document-editor-container">
        {showSource ? (
          <div className="editor-source-mode">
            <textarea
              ref={textareaRef}
              className="markdown-textarea"
              value={markdownContent}
              onChange={handleSourceChange}
              placeholder="Write in Markdown..."
              spellCheck
            />
          </div>
        ) : (
          <div
            ref={editorRef}
            className="wysiwyg-editor"
            contentEditable
            onInput={handleInput}
            onPaste={handlePaste}
            onKeyDown={handleKeyDown}
            suppressContentEditableWarning
            data-placeholder="Start writing your document..."
          />
        )}
      </div>
    );
  },
);
