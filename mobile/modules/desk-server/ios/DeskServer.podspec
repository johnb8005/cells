# The iOS side of the desk-server Expo module (see ../index.ts). desk/ is the
# Desk web build, copied in by scripts/bundle-web.ts; it lands in the app
# bundle as a folder, so the server finds it as Bundle.main's "desk".
Pod::Spec.new do |s|
  s.name           = 'DeskServer'
  s.version        = '0.1.0'
  s.summary        = 'Serves the bundled Desk web apps on 127.0.0.1'
  s.description    = s.summary
  s.license        = { type: 'Proprietary' }
  s.author         = 'Desk'
  s.homepage       = 'https://github.com/johnb8005/cells'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/johnb8005/cells.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '*.swift'
  s.resources = ['desk']
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES'
  }
end
