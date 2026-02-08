import React from "react";
import { createRoot } from "react-dom/client";
import "./index.css";

const APP_URL = "https://cells.nexys.io";

function Header() {
  return (
    <header className="fixed top-0 left-0 right-0 bg-white/80 backdrop-blur-sm border-b border-gray-100 z-50">
      <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center">
            <span className="text-white font-bold text-sm">ES</span>
          </div>
          <span className="font-semibold text-xl text-gray-900">EuroSheets</span>
        </div>
        <nav className="hidden md:flex items-center gap-8">
          <a href="#features" className="text-gray-600 hover:text-gray-900 transition">Features</a>
          <a href="#pricing" className="text-gray-600 hover:text-gray-900 transition">Pricing</a>
          <a href={APP_URL} className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 transition">
            Open App
          </a>
        </nav>
      </div>
    </header>
  );
}

function Hero() {
  return (
    <section className="pt-32 pb-20 px-6">
      <div className="max-w-4xl mx-auto text-center">
        <div className="inline-flex items-center gap-2 bg-blue-50 text-blue-700 px-4 py-2 rounded-full text-sm font-medium mb-6">
          <span className="w-2 h-2 bg-blue-500 rounded-full"></span>
          Made in Europe, for Europe
        </div>
        <h1 className="text-5xl md:text-6xl font-bold text-gray-900 mb-6 leading-tight">
          Your spreadsheet.<br />
          <span className="text-blue-600">Your data.</span>
        </h1>
        <p className="text-xl text-gray-600 mb-10 max-w-2xl mx-auto">
          A simple, privacy-focused spreadsheet for European businesses who don't want their sensitive data on Big Tech servers.
        </p>
        <div className="flex flex-col sm:flex-row gap-4 justify-center">
          <a
            href={APP_URL}
            className="bg-blue-600 text-white px-8 py-4 rounded-xl text-lg font-semibold hover:bg-blue-700 transition shadow-lg shadow-blue-600/25"
          >
            Start Free - No Signup
          </a>
          <a
            href="#features"
            className="bg-gray-100 text-gray-700 px-8 py-4 rounded-xl text-lg font-semibold hover:bg-gray-200 transition"
          >
            See Features
          </a>
        </div>
        <p className="text-sm text-gray-500 mt-6">
          Works in your browser. Data stays on your device.
        </p>
      </div>
    </section>
  );
}

function Features() {
  const features = [
    {
      icon: "🔒",
      title: "100% Private",
      description: "Your data never leaves your browser. No tracking, no analytics, no Big Tech surveillance.",
    },
    {
      icon: "📊",
      title: "Full Spreadsheet",
      description: "400+ Excel formulas, cell formatting, multiple sheets, and everything you expect.",
    },
    {
      icon: "📈",
      title: "Charts & Visualization",
      description: "Line, bar, pie, scatter, area charts. Export to PNG or copy to clipboard.",
    },
    {
      icon: "📁",
      title: "Excel Compatible",
      description: "Import and export .xlsx files. Work with your existing spreadsheets.",
    },
    {
      icon: "⚡",
      title: "Lightning Fast",
      description: "Canvas rendering and WebAssembly formulas. Handles thousands of rows smoothly.",
    },
    {
      icon: "🇪🇺",
      title: "European Hosted",
      description: "Cloud sync option hosted on European servers. GDPR compliant by design.",
    },
  ];

  return (
    <section id="features" className="py-20 px-6 bg-gray-50">
      <div className="max-w-6xl mx-auto">
        <div className="text-center mb-16">
          <h2 className="text-3xl md:text-4xl font-bold text-gray-900 mb-4">
            Everything you need, nothing you don't
          </h2>
          <p className="text-xl text-gray-600 max-w-2xl mx-auto">
            A focused spreadsheet built for privacy-conscious businesses.
          </p>
        </div>
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
          {features.map((feature, index) => (
            <div
              key={index}
              className="bg-white p-6 rounded-2xl border border-gray-100 hover:shadow-lg transition"
            >
              <div className="text-4xl mb-4">{feature.icon}</div>
              <h3 className="text-xl font-semibold text-gray-900 mb-2">{feature.title}</h3>
              <p className="text-gray-600">{feature.description}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Pricing() {
  return (
    <section id="pricing" className="py-20 px-6">
      <div className="max-w-4xl mx-auto">
        <div className="text-center mb-16">
          <h2 className="text-3xl md:text-4xl font-bold text-gray-900 mb-4">
            Simple, honest pricing
          </h2>
          <p className="text-xl text-gray-600">
            Free forever for local use. Pay only if you need cloud sync.
          </p>
        </div>
        <div className="grid md:grid-cols-2 gap-8">
          {/* Free Tier */}
          <div className="bg-white p-8 rounded-2xl border-2 border-gray-200">
            <div className="text-sm font-medium text-gray-500 mb-2">FREE</div>
            <div className="text-4xl font-bold text-gray-900 mb-2">
              0 <span className="text-lg font-normal text-gray-500">/ month</span>
            </div>
            <p className="text-gray-600 mb-6">Perfect for personal use</p>
            <ul className="space-y-3 mb-8">
              <li className="flex items-center gap-3">
                <span className="text-green-500">✓</span>
                <span className="text-gray-700">All spreadsheet features</span>
              </li>
              <li className="flex items-center gap-3">
                <span className="text-green-500">✓</span>
                <span className="text-gray-700">All chart types</span>
              </li>
              <li className="flex items-center gap-3">
                <span className="text-green-500">✓</span>
                <span className="text-gray-700">Excel import/export</span>
              </li>
              <li className="flex items-center gap-3">
                <span className="text-green-500">✓</span>
                <span className="text-gray-700">Local browser storage</span>
              </li>
              <li className="flex items-center gap-3">
                <span className="text-green-500">✓</span>
                <span className="text-gray-700">Works offline</span>
              </li>
            </ul>
            <a
              href={APP_URL}
              className="block text-center bg-gray-100 text-gray-700 px-6 py-3 rounded-xl font-semibold hover:bg-gray-200 transition"
            >
              Start Free
            </a>
          </div>

          {/* Pro Tier */}
          <div className="bg-blue-600 p-8 rounded-2xl text-white relative overflow-hidden">
            <div className="absolute top-4 right-4 bg-yellow-400 text-yellow-900 text-xs font-bold px-3 py-1 rounded-full">
              COMING SOON
            </div>
            <div className="text-sm font-medium text-blue-200 mb-2">PRO</div>
            <div className="text-4xl font-bold mb-2">
              1-5 <span className="text-lg font-normal text-blue-200">/ month</span>
            </div>
            <p className="text-blue-100 mb-6">For businesses that need cloud sync</p>
            <ul className="space-y-3 mb-8">
              <li className="flex items-center gap-3">
                <span className="text-blue-200">✓</span>
                <span>Everything in Free</span>
              </li>
              <li className="flex items-center gap-3">
                <span className="text-blue-200">✓</span>
                <span>Cloud sync across devices</span>
              </li>
              <li className="flex items-center gap-3">
                <span className="text-blue-200">✓</span>
                <span>Automatic backups</span>
              </li>
              <li className="flex items-center gap-3">
                <span className="text-blue-200">✓</span>
                <span>EU-hosted servers</span>
              </li>
              <li className="flex items-center gap-3">
                <span className="text-blue-200">✓</span>
                <span>Priority support</span>
              </li>
            </ul>
            <button
              disabled
              className="block w-full text-center bg-white/20 text-white px-6 py-3 rounded-xl font-semibold cursor-not-allowed"
            >
              Coming Soon
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

function CTA() {
  return (
    <section className="py-20 px-6 bg-gray-900">
      <div className="max-w-4xl mx-auto text-center">
        <h2 className="text-3xl md:text-4xl font-bold text-white mb-4">
          Ready to take control of your data?
        </h2>
        <p className="text-xl text-gray-400 mb-8">
          Start using EuroSheets today. No signup required.
        </p>
        <a
          href={APP_URL}
          className="inline-block bg-blue-600 text-white px-8 py-4 rounded-xl text-lg font-semibold hover:bg-blue-700 transition shadow-lg"
        >
          Open EuroSheets
        </a>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="py-12 px-6 bg-gray-950">
      <div className="max-w-6xl mx-auto">
        <div className="flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center">
              <span className="text-white font-bold text-sm">ES</span>
            </div>
            <span className="font-semibold text-xl text-white">EuroSheets</span>
          </div>
          <div className="flex items-center gap-6 text-gray-400">
            <a href="https://github.com/johnb8005/cells" className="hover:text-white transition">
              GitHub
            </a>
            <a href="#features" className="hover:text-white transition">
              Features
            </a>
            <a href="#pricing" className="hover:text-white transition">
              Pricing
            </a>
          </div>
          <div className="text-gray-500 text-sm">
            Made in Europe
          </div>
        </div>
      </div>
    </footer>
  );
}

function Landing() {
  return (
    <div className="min-h-screen bg-white">
      <Header />
      <main>
        <Hero />
        <Features />
        <Pricing />
        <CTA />
      </main>
      <Footer />
    </div>
  );
}

const root = createRoot(document.getElementById("root")!);
root.render(<Landing />);
