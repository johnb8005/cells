import ExpoModulesCore
import UIKit

// The iOS side of modules/desk-server (index.ts): starts the server that
// serves the bundled web build (DeskWebServer.swift) and shares the files pages
// hand it, since iOS has no Downloads folder to save them to.
public class DeskServerModule: Module {
  public func definition() -> ModuleDefinition {
    Name("DeskServer")

    AsyncFunction("start") { () throws -> String in
      try DeskWebServer.shared.start()
    }

    // Opens the share sheet (Save to Files, AirDrop, Mail…) for a file a
    // page handed over: `route` is the /download/<id>/<name> it got back.
    AsyncFunction("share") { (route: String) throws in
      guard let found = DeskWebServer.shared.downloaded(route) else {
        throw DeskServerError("That file is gone; try again")
      }
      // The share sheet names the file after its path, so give it its name
      let dir = FileManager.default.temporaryDirectory
        .appendingPathComponent("desk-share", isDirectory: true)
        .appendingPathComponent(found.file.lastPathComponent, isDirectory: true)
      try? FileManager.default.removeItem(at: dir)
      try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
      let named = dir.appendingPathComponent(found.name)
      try FileManager.default.copyItem(at: found.file, to: named)

      guard let presenter = self.appContext?.utilities?.currentViewController() else {
        throw DeskServerError("Nothing to show the share sheet on")
      }
      let sheet = UIActivityViewController(activityItems: [named], applicationActivities: nil)
      // iPad shows it as a popover, which needs an anchor
      if let popover = sheet.popoverPresentationController {
        popover.sourceView = presenter.view
        popover.sourceRect = CGRect(
          x: presenter.view.bounds.midX, y: presenter.view.bounds.maxY - 80, width: 1, height: 1)
        popover.permittedArrowDirections = []
      }
      presenter.present(sheet, animated: true)
    }.runOnQueue(.main)
  }
}
