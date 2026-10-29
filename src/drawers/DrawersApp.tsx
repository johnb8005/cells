import React, { useState } from "react";
import { DrawersToolbar } from "./DrawersToolbar";
import { DrawersSidebar } from "./DrawersSidebar";
import { DrawersFileList } from "./DrawersFileList";
import { CloudSidebar } from "../components/cloud/CloudSidebar";
import { LoginModal } from "../components/auth/LoginModal";
import "./DrawersApp.css";

export function DrawersApp() {
  const [cloudSidebarOpen, setCloudSidebarOpen] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);

  return (
    <div className="drawers-app-container">
      <CloudSidebar
        isOpen={cloudSidebarOpen}
        onClose={() => setCloudSidebarOpen(false)}
        currentWorkbookId="drawers"
        currentWorkbookName="Drawers"
        onOpenFile={() => {}}
        onShowLogin={() => setShowLoginModal(true)}
      />
      <div className="drawers-app">
        <DrawersToolbar
          onToggleCloud={() => setCloudSidebarOpen(!cloudSidebarOpen)}
          cloudOpen={cloudSidebarOpen}
          onShowLogin={() => setShowLoginModal(true)}
        />
        <div className="drawers-main">
          <DrawersSidebar />
          <DrawersFileList />
        </div>
      </div>
      {showLoginModal && (
        <LoginModal onClose={() => setShowLoginModal(false)} />
      )}
    </div>
  );
}
