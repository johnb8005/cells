import React, { useEffect, useRef, useState } from 'react';
import { documentStore } from './documentStore';
import './DocumentEditor.css';

interface DocumentEditorProps {
  onContentChange?: (content: string) => void;
}

// Dynamic import for Milkdown - only loads when component mounts
async function loadMilkdown() {
  const [
    { Editor, rootCtx, defaultValueCtx },
    { commonmark },
    { gfm },
    { history },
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

  return { Editor, rootCtx, defaultValueCtx, commonmark, gfm, history, listener, listenerCtx, clipboard, nord };
}

export function DocumentEditor({ onContentChange }: DocumentEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const editorInstanceRef = useRef<any>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!editorRef.current) return;

    let mounted = true;

    (async () => {
      const { Editor, rootCtx, defaultValueCtx, commonmark, gfm, history, listener, listenerCtx, clipboard, nord } = await loadMilkdown();

      if (!mounted || !editorRef.current) return;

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
      <div className="document-editor" ref={editorRef} style={{ opacity: isLoading ? 0 : 1 }} />
    </div>
  );
}
