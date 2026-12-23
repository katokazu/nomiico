Pod::Spec.new do |s|
  s.name           = 'NomiicoOcr'
  s.version        = '1.0.0'
  s.summary        = 'On-device text recognition for nomiico'
  s.description    = 'On-device text recognition for nomiico using the Vision framework'
  s.author         = 'nomiico'
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'Vision', 'ImageIO'

  s.source_files = '**/*.{h,m,swift}'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES'
  }
end
