import React, { useState, useEffect } from "react";
import { cloudStore } from "@desk/platform/cloud/cloudStore";
import { CLOUD_PROVIDERS, CloudProvider } from "@desk/platform/cloud/types";
import { ChevronDown, Check, Server } from "lucide-react";
import "./ProviderSelect.css";

export function ProviderSelect() {
  const [isOpen, setIsOpen] = useState(false);
  const [selected, setSelected] = useState<CloudProvider>(
    cloudStore.getProvider(),
  );

  useEffect(() => {
    const unsub = cloudStore.subscribe(() => {
      setSelected(cloudStore.getProvider());
    });
    return unsub;
  }, []);

  const handleSelect = (providerId: CloudProvider) => {
    const provider = CLOUD_PROVIDERS.find((p) => p.id === providerId);
    if (provider?.available) {
      cloudStore.setProvider(providerId);
      setIsOpen(false);
    }
  };

  const selectedProvider = CLOUD_PROVIDERS.find((p) => p.id === selected);

  return (
    <div className="provider-select">
      <label className="provider-label">
        <Server size={14} />
        Storage Provider
      </label>
      <button
        className="provider-select-trigger"
        onClick={() => setIsOpen(!isOpen)}
      >
        <span className="provider-name">{selectedProvider?.name}</span>
        <ChevronDown size={16} className={isOpen ? "rotated" : ""} />
      </button>

      {isOpen && (
        <>
          <div
            className="provider-select-backdrop"
            onClick={() => setIsOpen(false)}
          />
          <div className="provider-select-dropdown">
            {CLOUD_PROVIDERS.map((provider) => (
              <button
                key={provider.id}
                className={`provider-option ${provider.id === selected ? "selected" : ""} ${!provider.available ? "disabled" : ""}`}
                onClick={() => handleSelect(provider.id)}
                disabled={!provider.available}
              >
                <div className="provider-option-info">
                  <span className="provider-option-name">{provider.name}</span>
                  <span className="provider-option-desc">
                    {provider.available ? provider.description : "Coming soon"}
                  </span>
                </div>
                {provider.id === selected && <Check size={16} />}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
