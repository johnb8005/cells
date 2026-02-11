import React, { useEffect, useRef, useState, useImperativeHandle, forwardRef } from 'react';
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
}

interface DocumentEditorProps {
  onContentChange?: (content: string) => void;
  onReady?: () => void;
}

// Dynamic import for Milkdown - only loads when component mounts
async function loadMilkdown() {
  const [
    { Editor, rootCtx, defaultValueCtx, editorViewCtx, commandsCtx },
    commonmarkModule,
    { gfm },
    { history, undoCommand, redoCommand },
    { listener, listenerCtx },
    { clipboard },
    { nord },
  ] = await Promise.all([
    import('@milkdown/core'),
    import('@milkdown/preset-commonmark'),
    import('@milkdown/preset-gfm'),
    import('@milkdown/plugin-history'),
    import('@milkdown/plugin-listener'),
    import('@milkdown/plugin-clipboard'),
    import('@milkdown/theme-nord'),
  ]);

  const { commonmark, toggleStrongCommand, toggleEmphasisCommand, wrapInBlockquoteCommand,
    toggleInlineCodeCommand, insertHrCommand } = commonmarkModule;

  return {
    Editor, rootCtx, defaultValueCtx, editorViewCtx, commandsCtx,
    commonmark, gfm, history, listener, listenerCtx, clipboard, nord,
    toggleStrongCommand, toggleEmphasisCommand, wrapInBlockquoteCommand,
    toggleInlineCodeCommand, insertHrCommand, undoCommand, redoCommand
  };
}

export const DocumentEditor = forwardRef<EditorCommands, DocumentEditorProps>(
  function DocumentEditor({ onContentChange, onReady }, ref) {
    const editorRef = useRef<HTMLDivElement>(null);
    const editorInstanceRef = useRef<any>(null);
    const commandsRef = useRef<any>(null);
    const [isLoading, setIsLoading] = useState(true);

    // Expose commands to parent
    useImperativeHandle(ref, () => ({
      toggleBold: () => {
        if (commandsRef.current?.toggleStrongCommand) {
          editorInstanceRef.current?.action((ctx: any) => {
            const commands = ctx.get(commandsRef.current.commandsCtx);
            commands.call(commandsRef.current.toggleStrongCommand.key);
          });
        }
      },
      toggleItalic: () => {
        if (commandsRef.current?.toggleEmphasisCommand) {
          editorInstanceRef.current?.action((ctx: any) => {
            const commands = ctx.get(commandsRef.current.commandsCtx);
            commands.call(commandsRef.current.toggleEmphasisCommand.key);
          });
        }
      },
      toggleStrikethrough: () => {
        // GFM strikethrough - insert manually for now
        insertMarkdownSyntax('~~', '~~');
      },
      toggleBulletList: () => {
        insertAtLineStart('- ');
      },
      toggleOrderedList: () => {
        insertAtLineStart('1. ');
      },
      toggleTaskList: () => {
        insertAtLineStart('- [ ] ');
      },
      toggleBlockquote: () => {
        if (commandsRef.current?.wrapInBlockquoteCommand) {
          editorInstanceRef.current?.action((ctx: any) => {
            const commands = ctx.get(commandsRef.current.commandsCtx);
            commands.call(commandsRef.current.wrapInBlockquoteCommand.key);
          });
        } else {
          insertAtLineStart('> ');
        }
      },
      toggleCode: () => {
        if (commandsRef.current?.toggleInlineCodeCommand) {
          editorInstanceRef.current?.action((ctx: any) => {
            const commands = ctx.get(commandsRef.current.commandsCtx);
            commands.call(commandsRef.current.toggleInlineCodeCommand.key);
          });
        } else {
          insertMarkdownSyntax('`', '`');
        }
      },
      insertLink: () => {
        const url = prompt('Enter URL:');
        if (url) {
          insertMarkdownSyntax('[', `](${url})`);
        }
      },
      insertHorizontalRule: () => {
        if (commandsRef.current?.insertHrCommand) {
          editorInstanceRef.current?.action((ctx: any) => {
            const commands = ctx.get(commandsRef.current.commandsCtx);
            commands.call(commandsRef.current.insertHrCommand.key);
          });
        } else {
          insertText('\n\n---\n\n');
        }
      },
      insertTable: () => {
        insertText('\n\n| Header 1 | Header 2 | Header 3 |\n|----------|----------|----------|\n| Cell 1   | Cell 2   | Cell 3   |\n| Cell 4   | Cell 5   | Cell 6   |\n\n');
      },
      insertImage: () => {
        const url = prompt('Enter image URL:');
        if (url) {
          const alt = prompt('Enter alt text (optional):') || 'Image';
          insertText(`![${alt}](${url})`);
        }
      },
      insertCodeBlock: () => {
        const lang = prompt('Enter language (optional):') || '';
        insertText(`\n\n\`\`\`${lang}\n\n\`\`\`\n`);
      },
      undo: () => {
        if (commandsRef.current?.undoCommand) {
          editorInstanceRef.current?.action((ctx: any) => {
            const commands = ctx.get(commandsRef.current.commandsCtx);
            commands.call(commandsRef.current.undoCommand.key);
          });
        }
      },
      redo: () => {
        if (commandsRef.current?.redoCommand) {
          editorInstanceRef.current?.action((ctx: any) => {
            const commands = ctx.get(commandsRef.current.commandsCtx);
            commands.call(commandsRef.current.redoCommand.key);
          });
        }
      },
      setContent: (content: string) => {
        editorInstanceRef.current?.action((ctx: any) => {
          const view = ctx.get(commandsRef.current.editorViewCtx);
          if (view) {
            const { state } = view;
            const { tr, schema } = state;
            // Parse markdown content
            const parser = ctx.get('parserCtx');
            if (parser) {
              const doc = parser(content);
              const transaction = tr.replaceWith(0, state.doc.content.size, doc.content);
              view.dispatch(transaction);
            }
          }
        });
      },
    }));

    // Helper to insert text at cursor
    const insertText = (text: string) => {
      editorInstanceRef.current?.action((ctx: any) => {
        const view = ctx.get(commandsRef.current?.editorViewCtx);
        if (view) {
          const { state, dispatch } = view;
          const { tr, selection } = state;
          dispatch(tr.insertText(text, selection.from));
        }
      });
    };

    // Helper to wrap selection with markdown syntax
    const insertMarkdownSyntax = (before: string, after: string) => {
      editorInstanceRef.current?.action((ctx: any) => {
        const view = ctx.get(commandsRef.current?.editorViewCtx);
        if (view) {
          const { state, dispatch } = view;
          const { tr, selection } = state;
          const { from, to, empty } = selection;

          if (empty) {
            // No selection - insert placeholder
            const placeholder = 'text';
            dispatch(tr.insertText(`${before}${placeholder}${after}`, from));
          } else {
            // Wrap selection
            const selectedText = state.doc.textBetween(from, to);
            dispatch(tr.replaceWith(from, to, state.schema.text(`${before}${selectedText}${after}`)));
          }
        }
      });
    };

    // Helper to insert at line start
    const insertAtLineStart = (prefix: string) => {
      editorInstanceRef.current?.action((ctx: any) => {
        const view = ctx.get(commandsRef.current?.editorViewCtx);
        if (view) {
          const { state, dispatch } = view;
          const { tr, selection } = state;
          const { $from } = selection;
          const lineStart = $from.start();
          dispatch(tr.insertText(prefix, lineStart));
        }
      });
    };

    useEffect(() => {
      if (!editorRef.current) return;

      let mounted = true;

      (async () => {
        const modules = await loadMilkdown();
        const {
          Editor, rootCtx, defaultValueCtx, editorViewCtx, commandsCtx,
          commonmark, gfm, history, listener, listenerCtx, clipboard, nord,
          toggleStrongCommand, toggleEmphasisCommand, wrapInBlockquoteCommand,
          toggleInlineCodeCommand, insertHrCommand, undoCommand, redoCommand
        } = modules;

        if (!mounted || !editorRef.current) return;

        // Store commands context for later use
        commandsRef.current = {
          commandsCtx,
          editorViewCtx,
          toggleStrongCommand,
          toggleEmphasisCommand,
          wrapInBlockquoteCommand,
          toggleInlineCodeCommand,
          insertHrCommand,
          undoCommand,
          redoCommand,
        };

        const initialContent = documentStore.getContent();

        const editor = await Editor.make()
          .config((ctx) => {
            ctx.set(rootCtx, editorRef.current!);
            ctx.set(defaultValueCtx, initialContent);

            // Set up listener for content changes
            ctx.get(listenerCtx).markdownUpdated((ctx, markdown, prevMarkdown) => {
              if (markdown !== prevMarkdown) {
                documentStore.setContent(markdown);
                onContentChange?.(markdown);
              }
            });
          })
          .config(nord)
          .use(commonmark)
          .use(gfm)
          .use(history)
          .use(listener)
          .use(clipboard)
          .create();

        if (mounted) {
          editorInstanceRef.current = editor;
          setIsLoading(false);
          onReady?.();
        }
      })();

      return () => {
        mounted = false;
        editorInstanceRef.current?.destroy();
      };
    }, []);

    return (
      <div className="document-editor-container">
        {isLoading && (
          <div className="editor-loading">
            <div className="editor-loading-spinner" />
            <span>Loading editor...</span>
          </div>
        )}
        <div
          className="document-editor"
          ref={editorRef}
          style={{ opacity: isLoading ? 0 : 1 }}
        />
      </div>
    );
  }
);
