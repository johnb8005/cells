import React, { useEffect, useRef, useState, useImperativeHandle, forwardRef, useCallback } from 'react';
import { documentStore } from './documentStore';
import './DocumentEditor.css';

export interface EditorCommands {
  toggleBold: () => void;
  toggleItalic: () => void;
  toggleStrikethrough: () => void;
  toggleBulletList: () => void;
  toggleOrderedList: () => void;
  toggleTaskList: () => void;
  toggleBlockquote: () => void;
  toggleCode: () => void;
  insertLink: () => void;
  insertHorizontalRule: () => void;
  insertTable: () => void;
  insertImage: () => void;
  insertCodeBlock: () => void;
  undo: () => void;
  redo: () => void;
  setContent: (content: string) => void;
  toggleSource: () => void;
  isSourceView: () => boolean;
}

interface DocumentEditorProps {
  onContentChange?: (content: string) => void;
  onReady?: () => void;
}

// Simple markdown to HTML converter
function markdownToHtml(md: string): string {
  let html = md
    // Escape HTML
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    // Headers
    .replace(/^#### (.*$)/gim, '<h4>$1</h4>')
    .replace(/^### (.*$)/gim, '<h3>$1</h3>')
    .replace(/^## (.*$)/gim, '<h2>$1</h2>')
    .replace(/^# (.*$)/gim, '<h1>$1</h1>')
    // Bold & Italic
    .replace(/\*\*\*(.*?)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.*?)\*/g, '<em>$1</em>')
    .replace(/~~(.*?)~~/g, '<del>$1</del>')
    // Code
    .replace(/```(\w*)\n([\s\S]*?)```/g, '<pre><code class="language-$1">$2</code></pre>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    // Links & Images
    .replace(/!\[(.*?)\]\((.*?)\)/g, '<img alt="$1" src="$2" />')
    .replace(/\[(.*?)\]\((.*?)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    // Lists
    .replace(/^\s*- \[(x|X)\] (.*$)/gim, '<li class="task-done"><input type="checkbox" checked disabled /> $2</li>')
    .replace(/^\s*- \[ \] (.*$)/gim, '<li class="task"><input type="checkbox" disabled /> $1</li>')
    .replace(/^\s*[-*] (.*$)/gim, '<li>$1</li>')
    .replace(/^\s*\d+\. (.*$)/gim, '<li class="ordered">$1</li>')
    // Blockquotes
    .replace(/^> (.*$)/gim, '<blockquote>$1</blockquote>')
    // Horizontal rules
    .replace(/^---$/gim, '<hr />')
    .replace(/^\*\*\*$/gim, '<hr />')
    // Tables
    .replace(/^\|(.+)\|$/gim, (match, content) => {
      const cells = content.split('|').map((c: string) => c.trim());
      if (cells.every((c: string) => /^[-:]+$/.test(c))) {
        return ''; // Skip separator row
      }
      const isHeader = content.includes('---');
      const tag = isHeader ? 'th' : 'td';
      return `<tr>${cells.map((c: string) => `<${tag}>${c}</${tag}>`).join('')}</tr>`;
    })
    // Paragraphs
    .replace(/\n\n/g, '</p><p>')
    .replace(/\n/g, '<br />');

  // Wrap consecutive list items
  html = html.replace(/(<li>[\s\S]*?<\/li>)+/g, '<ul>$&</ul>');
  html = html.replace(/(<li class="ordered">[\s\S]*?<\/li>)+/g, '<ol>$&</ol>');
  html = html.replace(/(<li class="task(?:-done)?">[\s\S]*?<\/li>)+/g, '<ul class="task-list">$&</ul>');

  // Wrap in paragraph if not already structured
  if (!html.startsWith('<')) {
    html = `<p>${html}</p>`;
  }

  return html;
}

export const DocumentEditor = forwardRef<EditorCommands, DocumentEditorProps>(
  function DocumentEditor({ onContentChange, onReady }, ref) {
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const previewRef = useRef<HTMLDivElement>(null);
    const [content, setContent] = useState(documentStore.getContent());
    const [preview, setPreview] = useState('');
    const [showSource, setShowSource] = useState(false);
    const historyRef = useRef<{ past: string[]; future: string[] }>({ past: [], future: [] });

    // Update preview when content changes
    useEffect(() => {
      setPreview(markdownToHtml(content));
    }, [content]);

    // Notify parent when ready
    useEffect(() => {
      onReady?.();
    }, [onReady]);

    const updateContent = useCallback((newContent: string, saveHistory = true) => {
      if (saveHistory && content !== newContent) {
        historyRef.current.past.push(content);
        historyRef.current.future = [];
        if (historyRef.current.past.length > 100) {
          historyRef.current.past.shift();
        }
      }
      setContent(newContent);
      documentStore.setContent(newContent);
      onContentChange?.(newContent);
    }, [content, onContentChange]);

    const handleChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
      updateContent(e.target.value);
    }, [updateContent]);

    // Helper to wrap selection
    const wrapSelection = useCallback((before: string, after: string, placeholder = 'text') => {
      const textarea = textareaRef.current;
      if (!textarea) return;

      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const selectedText = content.substring(start, end);
      const textToInsert = selectedText || placeholder;
      const newContent = content.substring(0, start) + before + textToInsert + after + content.substring(end);

      updateContent(newContent);

      // Set cursor position
      setTimeout(() => {
        textarea.focus();
        const newStart = start + before.length;
        const newEnd = newStart + textToInsert.length;
        textarea.setSelectionRange(newStart, newEnd);
      }, 0);
    }, [content, updateContent]);

    // Helper to insert at line start
    const insertAtLineStart = useCallback((prefix: string) => {
      const textarea = textareaRef.current;
      if (!textarea) return;

      const start = textarea.selectionStart;
      const lineStart = content.lastIndexOf('\n', start - 1) + 1;
      const newContent = content.substring(0, lineStart) + prefix + content.substring(lineStart);

      updateContent(newContent);

      setTimeout(() => {
        textarea.focus();
        textarea.setSelectionRange(start + prefix.length, start + prefix.length);
      }, 0);
    }, [content, updateContent]);

    // Helper to insert text at cursor
    const insertAtCursor = useCallback((text: string) => {
      const textarea = textareaRef.current;
      if (!textarea) return;

      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const newContent = content.substring(0, start) + text + content.substring(end);

      updateContent(newContent);

      setTimeout(() => {
        textarea.focus();
        const newPos = start + text.length;
        textarea.setSelectionRange(newPos, newPos);
      }, 0);
    }, [content, updateContent]);

    // Keyboard shortcuts
    const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.metaKey || e.ctrlKey) {
        switch (e.key.toLowerCase()) {
          case 'b':
            e.preventDefault();
            wrapSelection('**', '**', 'bold text');
            break;
          case 'i':
            e.preventDefault();
            wrapSelection('*', '*', 'italic text');
            break;
          case 'k':
            e.preventDefault();
            const url = prompt('Enter URL:');
            if (url) wrapSelection('[', `](${url})`, 'link text');
            break;
          case 'z':
            if (e.shiftKey) {
              e.preventDefault();
              if (historyRef.current.future.length > 0) {
                const next = historyRef.current.future.pop()!;
                historyRef.current.past.push(content);
                setContent(next);
                documentStore.setContent(next);
              }
            } else {
              e.preventDefault();
              if (historyRef.current.past.length > 0) {
                const previous = historyRef.current.past.pop()!;
                historyRef.current.future.push(content);
                setContent(previous);
                documentStore.setContent(previous);
              }
            }
            break;
        }
      }
      // Tab key - insert spaces
      if (e.key === 'Tab') {
        e.preventDefault();
        insertAtCursor('  ');
      }
    }, [content, wrapSelection, insertAtCursor]);

    // Toggle source view
    const toggleSource = useCallback(() => {
      setShowSource(prev => !prev);
      if (!showSource) {
        // Switching to source - focus textarea
        setTimeout(() => textareaRef.current?.focus(), 0);
      }
    }, [showSource]);

    // Expose toggleSource for toolbar
    useImperativeHandle(ref, () => ({
      toggleBold: () => wrapSelection('**', '**', 'bold text'),
      toggleItalic: () => wrapSelection('*', '*', 'italic text'),
      toggleStrikethrough: () => wrapSelection('~~', '~~', 'strikethrough'),
      toggleBulletList: () => insertAtLineStart('- '),
      toggleOrderedList: () => insertAtLineStart('1. '),
      toggleTaskList: () => insertAtLineStart('- [ ] '),
      toggleBlockquote: () => insertAtLineStart('> '),
      toggleCode: () => wrapSelection('`', '`', 'code'),
      insertLink: () => {
        const url = prompt('Enter URL:');
        if (url) wrapSelection('[', `](${url})`, 'link text');
      },
      insertHorizontalRule: () => insertAtCursor('\n\n---\n\n'),
      insertTable: () => insertAtCursor('\n\n| Header 1 | Header 2 | Header 3 |\n|----------|----------|----------|\n| Cell 1   | Cell 2   | Cell 3   |\n\n'),
      insertImage: () => {
        const url = prompt('Enter image URL:');
        if (url) {
          const alt = prompt('Enter alt text:') || 'Image';
          insertAtCursor(`![${alt}](${url})`);
        }
      },
      insertCodeBlock: () => {
        const lang = prompt('Enter language (optional):') || '';
        insertAtCursor(`\n\n\`\`\`${lang}\ncode here\n\`\`\`\n\n`);
      },
      undo: () => {
        if (historyRef.current.past.length > 0) {
          const previous = historyRef.current.past.pop()!;
          historyRef.current.future.push(content);
          setContent(previous);
          documentStore.setContent(previous);
        }
      },
      redo: () => {
        if (historyRef.current.future.length > 0) {
          const next = historyRef.current.future.pop()!;
          historyRef.current.past.push(content);
          setContent(next);
          documentStore.setContent(next);
        }
      },
      setContent: (newContent: string) => {
        updateContent(newContent, false);
      },
      toggleSource,
      isSourceView: () => showSource,
    }), [content, wrapSelection, insertAtLineStart, insertAtCursor, updateContent, toggleSource, showSource]);

    return (
      <div className="document-editor-container">
        {showSource ? (
          // Source mode - show markdown textarea
          <div className="editor-source-mode">
            <textarea
              ref={textareaRef}
              className="markdown-textarea"
              value={content}
              onChange={handleChange}
              onKeyDown={handleKeyDown}
              placeholder="Start writing your document in Markdown..."
              spellCheck
            />
          </div>
        ) : (
          // Preview mode - WYSIWYG-like view
          <div
            ref={previewRef}
            className="markdown-preview wysiwyg-mode"
            dangerouslySetInnerHTML={{ __html: preview }}
          />
        )}
      </div>
    );
  }
);
