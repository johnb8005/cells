import React, { useState, useRef, useEffect } from "react";
import {
  BookOpen,
  BookUser,
  ChevronUp,
  FileSpreadsheet,
  FileText,
  HardDrive,
  CalendarDays,
  Layout,
  Mail,
  MessageCircle,
  StickyNote,
} from "lucide-react";
import { ROUTE_BASE as BASE_PATH } from "@desk/platform/config";
import { IN_SHELL, openInShell } from "@desk/platform/shellHost";
import "./ProductSwitcher.css";

interface Product {
  id: string;
  name: string;
  path: string;
  icon: React.ReactNode;
}

const PRODUCTS: Product[] = [
  {
    id: "cells",
    name: "Cells",
    path: `${BASE_PATH}/cells`,
    icon: <FileSpreadsheet size={14} />,
  },
  {
    id: "letters",
    name: "Letters",
    path: `${BASE_PATH}/docs`,
    icon: <FileText size={14} />,
  },
  {
    id: "boards",
    name: "Boards",
    path: `${BASE_PATH}/boards`,
    icon: <Layout size={14} />,
  },
  {
    id: "drawers",
    name: "Drawers",
    path: `${BASE_PATH}/drawers`,
    icon: <HardDrive size={14} />,
  },
  {
    id: "notes",
    name: "Notes",
    path: `${BASE_PATH}/notes`,
    icon: <StickyNote size={14} />,
  },
  {
    id: "calendar",
    name: "Calendar",
    path: `${BASE_PATH}/calendar`,
    icon: <CalendarDays size={14} />,
  },
  {
    id: "messages",
    name: "Messages",
    path: `${BASE_PATH}/messages`,
    icon: <MessageCircle size={14} />,
  },
  {
    id: "contacts",
    name: "Contacts",
    path: `${BASE_PATH}/contacts`,
    icon: <BookUser size={14} />,
  },
  {
    id: "mail",
    name: "Mail",
    path: `${BASE_PATH}/mail`,
    icon: <Mail size={14} />,
  },
  {
    id: "reader",
    name: "Reader",
    path: `${BASE_PATH}/reader`,
    icon: <BookOpen size={14} />,
  },
];

interface ProductSwitcherProps {
  currentProduct:
    | "cells"
    | "letters"
    | "boards"
    | "drawers"
    | "notes"
    | "calendar"
    | "messages"
    | "contacts"
    | "mail"
    | "reader";
}

export function ProductSwitcher({ currentProduct }: ProductSwitcherProps) {
  const [showDropdown, setShowDropdown] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const current = PRODUCTS.find((p) => p.id === currentProduct)!;

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setShowDropdown(false);
      }
    };
    if (showDropdown) {
      document.addEventListener("mousedown", handleClickOutside);
      return () =>
        document.removeEventListener("mousedown", handleClickOutside);
    }
  }, [showDropdown]);

  const handleSwitch = (product: Product) => {
    // In the Desk shell another app opens in a tab (or its open tab)
    if (
      product.id !== currentProduct &&
      !openInShell(product.path, BASE_PATH, { focusApp: true })
    ) {
      window.location.href = product.path;
    }
    setShowDropdown(false);
  };

  // The Desk shell's tabs and new tab page do this job there
  if (IN_SHELL) return null;

  return (
    <div className="product-switcher" ref={dropdownRef}>
      <button
        className="product-switcher-btn"
        onClick={() => setShowDropdown(!showDropdown)}
      >
        {current.icon}
        <span>{current.name}</span>
        <ChevronUp
          size={12}
          className={`chevron ${showDropdown ? "open" : ""}`}
        />
      </button>
      {showDropdown && (
        <div className="product-switcher-dropdown">
          {PRODUCTS.map((product) => (
            <button
              key={product.id}
              className={`product-switcher-item ${product.id === currentProduct ? "active" : ""}`}
              onClick={() => handleSwitch(product)}
            >
              {product.icon}
              <span>{product.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
