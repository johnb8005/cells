import { describe, expect, test } from "bun:test";
// @ts-expect-error plain JS config plugin
import { addImageCaptureQuery } from "../plugins/withCameraCapture";

const captureActions = (manifest: any): string[] =>
  (manifest.queries ?? []).flatMap((q: any) =>
    (q.intent ?? []).flatMap((i: any) =>
      (i.action ?? []).map((a: any) => a.$["android:name"]),
    ),
  );

describe("withCameraCapture", () => {
  test("lets the app see camera apps, next to the existing queries", () => {
    const manifest = {
      queries: [
        {
          intent: [
            {
              action: [{ $: { "android:name": "android.intent.action.VIEW" } }],
            },
          ],
        },
      ],
    };
    addImageCaptureQuery(manifest);
    expect(captureActions(manifest)).toEqual([
      "android.intent.action.VIEW",
      "android.media.action.IMAGE_CAPTURE",
    ]);
  });

  test("adds <queries> when there is none, and only once", () => {
    const manifest = {};
    addImageCaptureQuery(manifest);
    addImageCaptureQuery(manifest);
    expect(captureActions(manifest)).toEqual([
      "android.media.action.IMAGE_CAPTURE",
    ]);
  });
});
