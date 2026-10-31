import React from "react";
import {
  Archive,
  File,
  FileAudio,
  FileCode,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Folder,
  Image,
} from "lucide-react";
import type { DriveFile } from "./types";
import { getFileKind } from "./drawersUtils";
import { useObjectUrl } from "./useDrawers";

export function FileIcon({
  file,
  size = 24,
}: {
  file: DriveFile;
  size?: number;
}) {
  const kind = getFileKind(file);
  const props = {
    size,
    className: `dr-icon dr-icon-${kind}`,
    "aria-hidden": true,
  };
  switch (kind) {
    case "folder":
      return <Folder {...props} fill="currentColor" fillOpacity={0.2} />;
    case "image":
      return <Image {...props} />;
    case "spreadsheet":
      return <FileSpreadsheet {...props} />;
    case "document":
    case "pdf":
      return <FileText {...props} />;
    case "text":
      return <FileCode {...props} />;
    case "audio":
      return <FileAudio {...props} />;
    case "video":
      return <FileVideo {...props} />;
    case "archive":
      return <Archive {...props} />;
    default:
      return <File {...props} />;
  }
}

/** Image thumbnail for grid view, falling back to the type icon. */
export function FileThumbnail({ file }: { file: DriveFile }) {
  const isImage = getFileKind(file) === "image";
  const url = useObjectUrl(isImage ? file.id : null);
  if (isImage && url) {
    return <img src={url} alt="" className="dr-thumb-img" draggable={false} />;
  }
  return <FileIcon file={file} size={40} />;
}
