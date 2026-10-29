import React, { useState, useRef, useEffect } from "react";
import {
  FileText,
  Download,
  Upload,
  Plus,
  ChevronDown,
  Undo2,
  Redo2,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  List,
  ListOrdered,
  Quote,
  Code,
  Link2,
  Image,
  Table,
  Minus,
  CheckSquare,
  Moon,
  Sun,
  Cloud,
  User,
  FileCode,
  Eye,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  IndentIncrease,
  IndentDecrease,
} from "lucide-react";
import { documentStore } from "./documentStore";
import { themeStore } from "../theme/themeStore";
import { useTheme } from "../theme/useTheme";
import { authStore } from "../auth/authStore";
import { EditorCommands } from "./DocumentEditor";
import "./DocsToolbar.css";

interface DocsToolbarProps {
  editorCommands?: EditorCommands | null;
  onToggleCloud?: () => void;
  cloudOpen?: boolean;
  onShowLogin?: () => void;
}

const FONT_FAMILIES = [
  {
    label: "System Default",
    value: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  },
  { label: "Arial", value: "Arial, sans-serif" },
  { label: "Georgia", value: "Georgia, serif" },
  { label: "Times New Roman", value: '"Times New Roman", Times, serif' },
  { label: "Courier New", value: '"Courier New", Courier, monospace' },
  { label: "Verdana", value: "Verdana, sans-serif" },
  { label: "Trebuchet MS", value: '"Trebuchet MS", sans-serif' },
  { label: "Comic Sans MS", value: '"Comic Sans MS", cursive' },
];

const FONT_SIZES = [
  { label: "Tiny", value: "1" },
  { label: "Small", value: "2" },
  { label: "Normal", value: "3" },
  { label: "Medium", value: "4" },
  { label: "Large", value: "5" },
  { label: "Huge", value: "6" },
  { label: "Massive", value: "7" },
];

export function DocsToolbar({
  editorCommands,
  onToggleCloud,
  cloudOpen,
  onShowLogin,
}: DocsToolbarProps) {
  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const [insertMenuOpen, setInsertMenuOpen] = useState(false);
  const [fontMenuOpen, setFontMenuOpen] = useState(false);
  const [sizeMenuOpen, setSizeMenuOpen] = useState(false);
  const [isSourceView, setIsSourceView] = useState(false);
  const fileMenuRef = useRef<HTMLDivElement>(null);
  const insertMenuRef = useRef<HTMLDivElement>(null);
  const fontMenuRef = useRef<HTMLDivElement>(null);
  const sizeMenuRef = useRef<HTMLDivElement>(null);
  const { resolvedTheme } = useTheme();
  const [isLoggedIn, setIsLoggedIn] = useState(authStore.isLoggedIn());
  const [selectedFont, setSelectedFont] = useState("System Default");
  const [selectedSize, setSelectedSize] = useState("Normal");

  // Subscribe to auth changes
  useEffect(() => {
    return authStore.subscribe(() => {
      setIsLoggedIn(authStore.isLoggedIn());
    });
  }, []);

  // Close menus on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        fileMenuRef.current &&
        !fileMenuRef.current.contains(e.target as Node)
      ) {
        setFileMenuOpen(false);
      }
      if (
        insertMenuRef.current &&
        !insertMenuRef.current.contains(e.target as Node)
      ) {
        setInsertMenuOpen(false);
      }
      if (
        fontMenuRef.current &&
        !fontMenuRef.current.contains(e.target as Node)
      ) {
        setFontMenuOpen(false);
      }
      if (
        sizeMenuRef.current &&
        !sizeMenuRef.current.contains(e.target as Node)
      ) {
        setSizeMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleNewDocument = () => {
    if (confirm("Create a new document? Any unsaved changes will be lost.")) {
      documentStore.newDocument();
      window.location.reload();
    }
    setFileMenuOpen(false);
  };

  const handleExportMarkdown = () => {
    const markdown = documentStore.exportMarkdown();
    const blob = new Blob([markdown], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${documentStore.getTitle()}.md`;
    a.click();
    URL.revokeObjectURL(url);
    setFileMenuOpen(false);
  };

  const handleExportHtml = () => {
    const html = documentStore.exportHtml();
    const blob = new Blob([html], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${documentStore.getTitle()}.html`;
    a.click();
    URL.revokeObjectURL(url);
    setFileMenuOpen(false);
  };

  const handleImport = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".md,.markdown,.txt";
    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (file) {
        const text = await file.text();
        documentStore.setContent(text);
        documentStore.setTitle(file.name.replace(/\.(md|markdown|txt)$/, ""));
        window.location.reload();
      }
    };
    input.click();
    setFileMenuOpen(false);
  };

  const handleImportDocx = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".docx";
    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (file) {
        try {
          // Dynamically import mammoth for DOCX conversion
          const mammoth = await import("mammoth");
          const arrayBuffer = await file.arrayBuffer();
          // Convert to HTML first, then basic markdown conversion
          const result = await mammoth.convertToHtml({ arrayBuffer });
          // Basic HTML to Markdown conversion
          let markdown = result.value
            .replace(/<h1[^>]*>(.*?)<\/h1>/gi, "# $1\n\n")
            .replace(/<h2[^>]*>(.*?)<\/h2>/gi, "## $1\n\n")
            .replace(/<h3[^>]*>(.*?)<\/h3>/gi, "### $1\n\n")
            .replace(/<h4[^>]*>(.*?)<\/h4>/gi, "#### $1\n\n")
            .replace(/<strong[^>]*>(.*?)<\/strong>/gi, "**$1**")
            .replace(/<b[^>]*>(.*?)<\/b>/gi, "**$1**")
            .replace(/<em[^>]*>(.*?)<\/em>/gi, "*$1*")
            .replace(/<i[^>]*>(.*?)<\/i>/gi, "*$1*")
            .replace(/<a[^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/gi, "[$2]($1)")
            .replace(/<li[^>]*>(.*?)<\/li>/gi, "- $1\n")
            .replace(/<ul[^>]*>|<\/ul>/gi, "\n")
            .replace(/<ol[^>]*>|<\/ol>/gi, "\n")
            .replace(/<p[^>]*>(.*?)<\/p>/gi, "$1\n\n")
            .replace(/<br\s*\/?>/gi, "\n")
            .replace(/<[^>]+>/g, "") // Remove remaining HTML tags
            .replace(/&nbsp;/g, " ")
            .replace(/&amp;/g, "&")
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .replace(/\n{3,}/g, "\n\n") // Normalize multiple newlines
            .trim();
          documentStore.setContent(markdown);
          documentStore.setTitle(file.name.replace(/\.docx$/, ""));
          window.location.reload();
        } catch (err) {
          console.error("Failed to import DOCX:", err);
          alert("Failed to import DOCX file. Please try again.");
        }
      }
    };
    input.click();
    setFileMenuOpen(false);
  };

  const handleExportDocx = async () => {
    try {
      // Dynamically import docx library
      const { Document, Packer, Paragraph, TextRun, HeadingLevel } =
        await import("docx");

      const content = documentStore.getContent();
      const lines = content.split("\n");
      const children: any[] = [];

      for (const line of lines) {
        if (line.startsWith("### ")) {
          children.push(
            new Paragraph({
              text: line.slice(4),
              heading: HeadingLevel.HEADING_3,
            }),
          );
        } else if (line.startsWith("## ")) {
          children.push(
            new Paragraph({
              text: line.slice(3),
              heading: HeadingLevel.HEADING_2,
            }),
          );
        } else if (line.startsWith("# ")) {
          children.push(
            new Paragraph({
              text: line.slice(2),
              heading: HeadingLevel.HEADING_1,
            }),
          );
        } else if (line.startsWith("- ")) {
          children.push(
            new Paragraph({
              text: line.slice(2),
              bullet: { level: 0 },
            }),
          );
        } else if (line.trim() === "") {
          children.push(new Paragraph({ text: "" }));
        } else {
          // Handle basic markdown formatting
          const text = line
            .replace(/\*\*(.*?)\*\*/g, "$1") // Remove bold markers (basic)
            .replace(/\*(.*?)\*/g, "$1") // Remove italic markers
            .replace(/~~(.*?)~~/g, "$1"); // Remove strikethrough markers

          children.push(
            new Paragraph({
              children: [new TextRun(text)],
            }),
          );
        }
      }

      const doc = new Document({
        sections: [{ children }],
      });

      const blob = await Packer.toBlob(doc);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${documentStore.getTitle()}.docx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error("Failed to export DOCX:", err);
      alert("Failed to export DOCX file. Please try again.");
    }
    setFileMenuOpen(false);
  };

  const handlePrint = () => {
    window.print();
    setFileMenuOpen(false);
  };

  const toggleTheme = () => {
    themeStore.toggleTheme();
  };

  const handleToggleSource = () => {
    editorCommands?.toggleSource();
    setIsSourceView(editorCommands?.isSourceView() ?? false);
  };

  // Font handlers
  const handleFontChange = (font: { label: string; value: string }) => {
    editorCommands?.setFontFamily(font.value);
    setSelectedFont(font.label);
    setFontMenuOpen(false);
  };

  const handleSizeChange = (size: { label: string; value: string }) => {
    editorCommands?.setFontSize(size.value);
    setSelectedSize(size.label);
    setSizeMenuOpen(false);
  };

  // Insert menu handlers
  const handleInsertTable = () => {
    editorCommands?.insertTable();
    setInsertMenuOpen(false);
  };

  const handleInsertImage = () => {
    editorCommands?.insertImage();
    setInsertMenuOpen(false);
  };

  const handleInsertLink = () => {
    editorCommands?.insertLink();
    setInsertMenuOpen(false);
  };

  const handleInsertHr = () => {
    editorCommands?.insertHorizontalRule();
    setInsertMenuOpen(false);
  };

  const handleInsertCodeBlock = () => {
    editorCommands?.insertCodeBlock();
    setInsertMenuOpen(false);
  };

  const handleInsertBlockquote = () => {
    editorCommands?.toggleBlockquote();
    setInsertMenuOpen(false);
  };

  return (
    <div className="docs-toolbar">
      <div className="toolbar-left">
        <div className="toolbar-logo">
          <FileText size={20} />
          <span>Letters</span>
        </div>

        {/* File Menu */}
        <div className="toolbar-menu" ref={fileMenuRef}>
          <button
            className={`toolbar-menu-btn ${fileMenuOpen ? "active" : ""}`}
            onClick={() => setFileMenuOpen(!fileMenuOpen)}
          >
            File
            <ChevronDown size={14} />
          </button>
          {fileMenuOpen && (
            <div className="toolbar-dropdown">
              <button onClick={handleNewDocument}>
                <Plus size={16} />
                New Document
              </button>
              <div className="dropdown-divider" />
              <button onClick={handleImport}>
                <Upload size={16} />
                Import Markdown (.md, .txt)
              </button>
              <button onClick={handleImportDocx}>
                <Upload size={16} />
                Import Word (.docx)
              </button>
              <div className="dropdown-divider" />
              <button onClick={handleExportMarkdown}>
                <Download size={16} />
                Export as Markdown
              </button>
              <button onClick={handleExportHtml}>
                <Download size={16} />
                Export as HTML
              </button>
              <button onClick={handleExportDocx}>
                <Download size={16} />
                Export as Word (.docx)
              </button>
              <div className="dropdown-divider" />
              <button onClick={handlePrint}>
                <FileText size={16} />
                Print
              </button>
            </div>
          )}
        </div>

        {/* Insert Menu */}
        <div className="toolbar-menu" ref={insertMenuRef}>
          <button
            className={`toolbar-menu-btn ${insertMenuOpen ? "active" : ""}`}
            onClick={() => setInsertMenuOpen(!insertMenuOpen)}
          >
            Insert
            <ChevronDown size={14} />
          </button>
          {insertMenuOpen && (
            <div className="toolbar-dropdown">
              <button onClick={handleInsertTable}>
                <Table size={16} />
                Table
              </button>
              <button onClick={handleInsertImage}>
                <Image size={16} />
                Image
              </button>
              <button onClick={handleInsertLink}>
                <Link2 size={16} />
                Link
              </button>
              <div className="dropdown-divider" />
              <button onClick={handleInsertHr}>
                <Minus size={16} />
                Horizontal Rule
              </button>
              <button onClick={handleInsertCodeBlock}>
                <Code size={16} />
                Code Block
              </button>
              <button onClick={handleInsertBlockquote}>
                <Quote size={16} />
                Block Quote
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="toolbar-center">
        {/* Undo/Redo */}
        <div className="toolbar-group">
          <button
            className="toolbar-btn"
            title="Undo (Ctrl+Z)"
            onClick={() => editorCommands?.undo()}
          >
            <Undo2 size={18} />
          </button>
          <button
            className="toolbar-btn"
            title="Redo (Ctrl+Y)"
            onClick={() => editorCommands?.redo()}
          >
            <Redo2 size={18} />
          </button>
        </div>

        <div className="toolbar-separator" />

        {/* Font Family */}
        <div className="toolbar-menu font-menu" ref={fontMenuRef}>
          <button
            className={`toolbar-select-btn ${fontMenuOpen ? "active" : ""}`}
            onClick={() => setFontMenuOpen(!fontMenuOpen)}
            title="Font Family"
          >
            <span className="select-label">{selectedFont}</span>
            <ChevronDown size={14} />
          </button>
          {fontMenuOpen && (
            <div className="toolbar-dropdown font-dropdown">
              {FONT_FAMILIES.map((font) => (
                <button
                  key={font.label}
                  onClick={() => handleFontChange(font)}
                  style={{ fontFamily: font.value }}
                >
                  {font.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Font Size */}
        <div className="toolbar-menu size-menu" ref={sizeMenuRef}>
          <button
            className={`toolbar-select-btn ${sizeMenuOpen ? "active" : ""}`}
            onClick={() => setSizeMenuOpen(!sizeMenuOpen)}
            title="Font Size"
          >
            <span className="select-label">{selectedSize}</span>
            <ChevronDown size={14} />
          </button>
          {sizeMenuOpen && (
            <div className="toolbar-dropdown size-dropdown">
              {FONT_SIZES.map((size) => (
                <button key={size.label} onClick={() => handleSizeChange(size)}>
                  {size.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="toolbar-separator" />

        {/* Text formatting buttons */}
        <div className="toolbar-group">
          <button
            className="toolbar-btn"
            title="Bold (Ctrl+B)"
            onClick={() => editorCommands?.toggleBold()}
          >
            <Bold size={18} />
          </button>
          <button
            className="toolbar-btn"
            title="Italic (Ctrl+I)"
            onClick={() => editorCommands?.toggleItalic()}
          >
            <Italic size={18} />
          </button>
          <button
            className="toolbar-btn"
            title="Underline (Ctrl+U)"
            onClick={() => editorCommands?.toggleUnderline()}
          >
            <Underline size={18} />
          </button>
          <button
            className="toolbar-btn"
            title="Strikethrough"
            onClick={() => editorCommands?.toggleStrikethrough()}
          >
            <Strikethrough size={18} />
          </button>
        </div>

        <div className="toolbar-separator" />

        {/* Alignment buttons */}
        <div className="toolbar-group">
          <button
            className="toolbar-btn"
            title="Align Left"
            onClick={() => editorCommands?.alignLeft()}
          >
            <AlignLeft size={18} />
          </button>
          <button
            className="toolbar-btn"
            title="Align Center"
            onClick={() => editorCommands?.alignCenter()}
          >
            <AlignCenter size={18} />
          </button>
          <button
            className="toolbar-btn"
            title="Align Right"
            onClick={() => editorCommands?.alignRight()}
          >
            <AlignRight size={18} />
          </button>
          <button
            className="toolbar-btn"
            title="Justify"
            onClick={() => editorCommands?.alignJustify()}
          >
            <AlignJustify size={18} />
          </button>
        </div>

        <div className="toolbar-separator" />

        {/* Indentation */}
        <div className="toolbar-group">
          <button
            className="toolbar-btn"
            title="Decrease Indent (Shift+Tab)"
            onClick={() => editorCommands?.outdent()}
          >
            <IndentDecrease size={18} />
          </button>
          <button
            className="toolbar-btn"
            title="Increase Indent (Tab)"
            onClick={() => editorCommands?.indent()}
          >
            <IndentIncrease size={18} />
          </button>
        </div>

        <div className="toolbar-separator" />

        {/* Lists */}
        <div className="toolbar-group">
          <button
            className="toolbar-btn"
            title="Bullet List"
            onClick={() => editorCommands?.toggleBulletList()}
          >
            <List size={18} />
          </button>
          <button
            className="toolbar-btn"
            title="Numbered List"
            onClick={() => editorCommands?.toggleOrderedList()}
          >
            <ListOrdered size={18} />
          </button>
          <button
            className="toolbar-btn"
            title="Task List"
            onClick={() => editorCommands?.toggleTaskList()}
          >
            <CheckSquare size={18} />
          </button>
        </div>

        <div className="toolbar-separator" />

        {/* Block formatting */}
        <div className="toolbar-group">
          <button
            className="toolbar-btn"
            title="Block Quote"
            onClick={() => editorCommands?.toggleBlockquote()}
          >
            <Quote size={18} />
          </button>
          <button
            className="toolbar-btn"
            title="Code"
            onClick={() => editorCommands?.toggleCode()}
          >
            <Code size={18} />
          </button>
          <button
            className="toolbar-btn"
            title="Link"
            onClick={() => editorCommands?.insertLink()}
          >
            <Link2 size={18} />
          </button>
        </div>
      </div>

      <div className="toolbar-right">
        <button
          className={`toolbar-btn source-btn ${isSourceView ? "active" : ""}`}
          onClick={handleToggleSource}
          title={isSourceView ? "Show Preview" : "Show Markdown Source"}
        >
          {isSourceView ? <Eye size={18} /> : <FileCode size={18} />}
        </button>

        <button
          className={`toolbar-btn cloud-btn ${cloudOpen ? "active" : ""}`}
          onClick={onToggleCloud}
          title="Cloud Storage"
        >
          <Cloud size={18} />
        </button>

        <button
          className="toolbar-btn user-btn"
          onClick={onShowLogin}
          title={isLoggedIn ? "Account" : "Sign In"}
        >
          <User size={18} />
          {isLoggedIn && <span className="user-indicator" />}
        </button>

        <button
          className="toolbar-btn theme-btn"
          onClick={toggleTheme}
          title={`Switch to ${resolvedTheme === "light" ? "dark" : "light"} mode`}
        >
          {resolvedTheme === "light" ? <Moon size={18} /> : <Sun size={18} />}
        </button>
      </div>
    </div>
  );
}
