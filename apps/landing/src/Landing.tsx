import React from "react";
import { createRoot } from "react-dom/client";

const APP_URL = "https://cells.nexys.io";

function Header() {
  return (
    <header className="fixed top-0 left-0 right-0 bg-white/90 backdrop-blur-md border-b border-gray-100 z-50">
      <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-gradient-to-br from-blue-600 to-indigo-600 rounded-xl flex items-center justify-center shadow-lg shadow-blue-600/20">
            <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M3 14h18m-9-4v8m-7 0h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
            </svg>
          </div>
          <span className="font-bold text-xl text-gray-900">EuroSheets</span>
        </div>
        <nav className="hidden md:flex items-center gap-8">
          <a href="#features" className="text-gray-600 hover:text-gray-900 transition font-medium">Features</a>
          <a href="#pricing" className="text-gray-600 hover:text-gray-900 transition font-medium">Pricing</a>
          <a
            href={APP_URL}
            className="bg-gradient-to-r from-blue-600 to-indigo-600 text-white px-5 py-2.5 rounded-xl hover:shadow-lg hover:shadow-blue-600/25 transition-all duration-300 font-semibold"
          >
            Launch App
          </a>
        </nav>
      </div>
    </header>
  );
}

function Hero() {
  return (
    <section className="relative overflow-hidden">
      {/* Animated background */}
      <div className="absolute inset-0 bg-gradient-to-br from-blue-50 via-white to-indigo-50"></div>
      <div className="absolute top-20 left-10 w-72 h-72 bg-blue-400/20 rounded-full blur-3xl animate-pulse"></div>
      <div className="absolute bottom-20 right-10 w-96 h-96 bg-indigo-400/20 rounded-full blur-3xl animate-pulse"></div>

      <div className="relative z-10 max-w-5xl mx-auto px-6 pt-32 pb-16 text-center">
        {/* Badge */}
        <div className="inline-flex items-center gap-2 bg-white text-blue-700 px-5 py-2.5 rounded-full text-sm font-semibold mb-8 shadow-lg shadow-gray-200/50 border border-blue-100">
          <span className="flex h-2 w-2 relative">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-blue-500"></span>
          </span>
          100% European • Zero Big Tech
        </div>

        {/* Main headline */}
        <h1 className="text-5xl md:text-7xl font-black text-gray-900 mb-6 leading-[1.1] tracking-tight">
          Spreadsheets that
          <span className="block bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 bg-clip-text text-transparent">
            respect your privacy
          </span>
        </h1>

        <p className="text-xl md:text-2xl text-gray-600 mb-10 max-w-2xl mx-auto leading-relaxed">
          Finally, a powerful spreadsheet where your business data stays <strong className="text-gray-900">yours</strong>.
          No surveillance. No data mining. Just spreadsheets.
        </p>

        {/* CTA buttons */}
        <div className="flex flex-col sm:flex-row gap-4 justify-center mb-8">
          <a
            href={APP_URL}
            className="group bg-gradient-to-r from-blue-600 to-indigo-600 text-white px-8 py-4 rounded-2xl text-lg font-bold hover:shadow-2xl hover:shadow-blue-600/30 transition-all duration-300 hover:-translate-y-1"
          >
            Start Free Now
            <span className="inline-block ml-2 group-hover:translate-x-1 transition-transform">→</span>
          </a>
          <a
            href="#features"
            className="group bg-white text-gray-700 px-8 py-4 rounded-2xl text-lg font-bold border-2 border-gray-200 hover:border-gray-300 hover:shadow-lg transition-all duration-300"
          >
            Learn More
          </a>
        </div>

        {/* Trust indicators */}
        <div className="flex flex-wrap items-center justify-center gap-6 text-sm text-gray-500 mb-12">
          <div className="flex items-center gap-2">
            <svg className="w-5 h-5 text-green-500" fill="currentColor" viewBox="0 0 20 20">
              <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
            </svg>
            No signup required
          </div>
          <div className="flex items-center gap-2">
            <svg className="w-5 h-5 text-green-500" fill="currentColor" viewBox="0 0 20 20">
              <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
            </svg>
            Works offline
          </div>
          <div className="flex items-center gap-2">
            <svg className="w-5 h-5 text-green-500" fill="currentColor" viewBox="0 0 20 20">
              <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
            </svg>
            GDPR compliant
          </div>
        </div>

        {/* App preview */}
        <div className="max-w-4xl mx-auto">
          <div className="bg-white rounded-2xl shadow-2xl shadow-gray-300/50 border border-gray-200 overflow-hidden">
            <div className="bg-gray-100 px-4 py-3 flex items-center gap-2 border-b border-gray-200">
              <div className="flex gap-1.5">
                <div className="w-3 h-3 rounded-full bg-red-400"></div>
                <div className="w-3 h-3 rounded-full bg-yellow-400"></div>
                <div className="w-3 h-3 rounded-full bg-green-400"></div>
              </div>
              <div className="flex-1 text-center text-sm text-gray-500 font-medium">EuroSheets</div>
            </div>
            <div className="bg-gradient-to-br from-gray-50 to-white p-4">
              {/* Fake spreadsheet grid */}
              <div className="grid grid-cols-6 gap-px bg-gray-200 text-xs">
                <div className="bg-gray-100 p-2 font-semibold text-gray-600"></div>
                <div className="bg-gray-100 p-2 font-semibold text-gray-600 text-center">A</div>
                <div className="bg-gray-100 p-2 font-semibold text-gray-600 text-center">B</div>
                <div className="bg-gray-100 p-2 font-semibold text-gray-600 text-center">C</div>
                <div className="bg-gray-100 p-2 font-semibold text-gray-600 text-center">D</div>
                <div className="bg-gray-100 p-2 font-semibold text-gray-600 text-center">E</div>

                <div className="bg-gray-100 p-2 font-semibold text-gray-600 text-center">1</div>
                <div className="bg-blue-50 p-2 text-blue-700 font-semibold">Revenue</div>
                <div className="bg-white p-2">Q1</div>
                <div className="bg-white p-2">Q2</div>
                <div className="bg-white p-2">Q3</div>
                <div className="bg-white p-2">Q4</div>

                <div className="bg-gray-100 p-2 font-semibold text-gray-600 text-center">2</div>
                <div className="bg-white p-2">Sales</div>
                <div className="bg-white p-2 text-green-600 font-medium">€45,200</div>
                <div className="bg-white p-2 text-green-600 font-medium">€52,800</div>
                <div className="bg-white p-2 text-green-600 font-medium">€61,400</div>
                <div className="bg-white p-2 text-green-600 font-medium">€78,900</div>

                <div className="bg-gray-100 p-2 font-semibold text-gray-600 text-center">3</div>
                <div className="bg-white p-2">Services</div>
                <div className="bg-white p-2">€12,500</div>
                <div className="bg-white p-2">€15,200</div>
                <div className="bg-white p-2">€18,900</div>
                <div className="bg-white p-2">€22,100</div>

                <div className="bg-gray-100 p-2 font-semibold text-gray-600 text-center">4</div>
                <div className="bg-yellow-50 p-2 font-semibold">Total</div>
                <div className="bg-yellow-50 p-2 font-semibold text-blue-600">=SUM(B2:B3)</div>
                <div className="bg-yellow-50 p-2 font-semibold text-gray-700">€68,000</div>
                <div className="bg-yellow-50 p-2 font-semibold text-gray-700">€80,300</div>
                <div className="bg-yellow-50 p-2 font-semibold text-gray-700">€101,000</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}


function Features() {
  const features = [
    {
      icon: "🔒",
      title: "True Privacy",
      description: "Your data lives in your browser. We literally cannot see it. No tracking pixels, no analytics, no backdoors.",
      color: "blue",
    },
    {
      icon: "⚡",
      title: "Blazing Fast",
      description: "WebAssembly-powered formulas. Canvas rendering. Handles 100K+ rows without breaking a sweat.",
      color: "yellow",
    },
    {
      icon: "📊",
      title: "Beautiful Charts",
      description: "Line, bar, pie, scatter, area charts. Animated time series. Export to PNG with one click.",
      color: "green",
    },
    {
      icon: "📁",
      title: "Excel Compatible",
      description: "Import your .xlsx files. Export when you need to share. Full formula compatibility.",
      color: "purple",
    },
    {
      icon: "🌐",
      title: "Works Offline",
      description: "No internet? No problem. Full functionality offline. Your data syncs when you're back online.",
      color: "indigo",
    },
    {
      icon: "🇪🇺",
      title: "EU Hosted",
      description: "When you want cloud sync, it's on European servers. GDPR compliant by design, not by checkbox.",
      color: "pink",
    },
  ];

  return (
    <section id="features" className="py-24 px-6 bg-white">
      <div className="max-w-6xl mx-auto">
        <div className="text-center mb-16">
          <div className="inline-flex items-center gap-2 bg-green-100 text-green-700 px-4 py-2 rounded-full text-sm font-semibold mb-6">
            Why EuroSheets
          </div>
          <h2 className="text-4xl md:text-5xl font-black text-gray-900 mb-6">
            All the power.<br />None of the surveillance.
          </h2>
          <p className="text-xl text-gray-600 max-w-2xl mx-auto">
            Everything you need for serious spreadsheet work, built with privacy as the foundation.
          </p>
        </div>
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
          {features.map((feature, index) => (
            <div
              key={index}
              className="group p-8 rounded-3xl border-2 border-gray-100 hover:border-blue-200 hover:shadow-xl hover:shadow-blue-100/50 transition-all duration-300 hover:-translate-y-1"
            >
              <div className="text-5xl mb-6 group-hover:scale-110 transition-transform duration-300">{feature.icon}</div>
              <h3 className="text-xl font-bold text-gray-900 mb-3">{feature.title}</h3>
              <p className="text-gray-600 leading-relaxed">{feature.description}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Pricing() {
  return (
    <section id="pricing" className="py-24 px-6 bg-gradient-to-b from-gray-50 to-white">
      <div className="max-w-5xl mx-auto">
        <div className="text-center mb-16">
          <div className="inline-flex items-center gap-2 bg-blue-100 text-blue-700 px-4 py-2 rounded-full text-sm font-semibold mb-6">
            Simple Pricing
          </div>
          <h2 className="text-4xl md:text-5xl font-black text-gray-900 mb-6">
            Free forever.<br />Pay only for cloud.
          </h2>
          <p className="text-xl text-gray-600">
            No tricks. No "per user" pricing. No feature gates.
          </p>
        </div>
        <div className="grid md:grid-cols-2 gap-8 max-w-4xl mx-auto">
          {/* Free Tier */}
          <div className="relative bg-white p-10 rounded-3xl border-2 border-gray-200 hover:border-gray-300 transition-all">
            <div className="text-sm font-bold text-gray-400 tracking-wider mb-4">FREE FOREVER</div>
            <div className="flex items-baseline gap-2 mb-2">
              <span className="text-6xl font-black text-gray-900">€0</span>
            </div>
            <p className="text-gray-500 mb-8">Everything runs locally in your browser</p>
            <ul className="space-y-4 mb-10">
              {[
                "Unlimited spreadsheets",
                "All 400+ formulas",
                "All chart types",
                "Excel import/export",
                "Offline support",
                "No data limits",
              ].map((item, i) => (
                <li key={i} className="flex items-center gap-3">
                  <div className="w-6 h-6 rounded-full bg-green-100 flex items-center justify-center flex-shrink-0">
                    <svg className="w-4 h-4 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                    </svg>
                  </div>
                  <span className="text-gray-700">{item}</span>
                </li>
              ))}
            </ul>
            <a
              href={APP_URL}
              className="block text-center bg-gray-100 text-gray-800 px-8 py-4 rounded-2xl font-bold hover:bg-gray-200 transition-all"
            >
              Start Free Now
            </a>
          </div>

          {/* Pro Tier */}
          <div className="relative bg-gradient-to-br from-blue-600 to-indigo-700 p-10 rounded-3xl text-white shadow-2xl shadow-blue-600/30">
            <div className="absolute -top-4 left-1/2 -translate-x-1/2 bg-gradient-to-r from-yellow-400 to-orange-400 text-gray-900 text-xs font-black px-4 py-1.5 rounded-full shadow-lg">
              COMING SOON
            </div>
            <div className="text-sm font-bold text-blue-200 tracking-wider mb-4">PRO</div>
            <div className="flex items-baseline gap-2 mb-2">
              <span className="text-6xl font-black">€1-5</span>
              <span className="text-blue-200">/month</span>
            </div>
            <p className="text-blue-100 mb-8">Cloud sync when you need it</p>
            <ul className="space-y-4 mb-10">
              {[
                "Everything in Free",
                "Cloud sync across devices",
                "Automatic backups",
                "EU-hosted servers",
                "Priority support",
                "Team sharing (soon)",
              ].map((item, i) => (
                <li key={i} className="flex items-center gap-3">
                  <div className="w-6 h-6 rounded-full bg-white/20 flex items-center justify-center flex-shrink-0">
                    <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                    </svg>
                  </div>
                  <span className="text-white/90">{item}</span>
                </li>
              ))}
            </ul>
            <button
              disabled
              className="block w-full text-center bg-white/20 backdrop-blur text-white px-8 py-4 rounded-2xl font-bold cursor-not-allowed"
            >
              Join Waitlist
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

function CTA() {
  return (
    <section className="py-24 px-6 bg-gray-900 relative overflow-hidden">
      <div className="absolute inset-0 opacity-30">
        <div className="absolute top-0 left-1/4 w-96 h-96 bg-blue-500/30 rounded-full blur-3xl"></div>
        <div className="absolute bottom-0 right-1/4 w-96 h-96 bg-indigo-500/30 rounded-full blur-3xl"></div>
      </div>
      <div className="relative z-10 max-w-4xl mx-auto text-center">
        <h2 className="text-4xl md:text-5xl font-black text-white mb-6">
          Your data. Your business.<br />
          <span className="text-blue-400">Your choice.</span>
        </h2>
        <p className="text-xl text-gray-400 mb-10 max-w-2xl mx-auto">
          Join thousands of European businesses who've taken back control of their spreadsheets.
        </p>
        <a
          href={APP_URL}
          className="inline-flex items-center gap-3 bg-white text-gray-900 px-10 py-5 rounded-2xl text-xl font-bold hover:shadow-2xl hover:shadow-white/20 transition-all duration-300 hover:-translate-y-1"
        >
          Open EuroSheets
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
          </svg>
        </a>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="py-12 px-6 bg-gray-950 border-t border-gray-800">
      <div className="max-w-6xl mx-auto">
        <div className="flex flex-col md:flex-row items-center justify-between gap-8">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-gradient-to-br from-blue-600 to-indigo-600 rounded-xl flex items-center justify-center">
              <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M3 14h18m-9-4v8m-7 0h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
              </svg>
            </div>
            <span className="font-bold text-xl text-white">EuroSheets</span>
          </div>
          <div className="flex items-center gap-8 text-gray-400">
            <a href="https://github.com/johnb8005/cells" className="hover:text-white transition flex items-center gap-2">
              <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                <path fillRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" clipRule="evenodd" />
              </svg>
              GitHub
            </a>
            <a href="#features" className="hover:text-white transition">Features</a>
            <a href="#pricing" className="hover:text-white transition">Pricing</a>
          </div>
          <div className="flex items-center gap-2 text-gray-500 text-sm">
            <span className="text-lg">🇪🇺</span>
            Made in Europe
          </div>
        </div>
        <div className="mt-8 pt-8 border-t border-gray-800 text-center text-gray-500 text-sm">
          © 2025 EuroSheets. Your data stays yours.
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
