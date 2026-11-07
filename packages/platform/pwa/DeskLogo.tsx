import { useId } from "react";
import { deskIconSvg } from "./deskIcon";

// The Desk icon inline, for headers and footers
export function DeskLogo({ size = 32 }: { size?: number }) {
  const id = useId().replace(/[^a-zA-Z0-9-]/g, "");
  return (
    <span
      aria-hidden="true"
      style={{ display: "inline-flex", width: size, height: size }}
      dangerouslySetInnerHTML={{ __html: deskIconSvg("any", size, `${id}-`) }}
    />
  );
}
