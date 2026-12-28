# One-shot project surgery: registers the Group Sky widget extension in
# App.xcodeproj. Safe to re-run (skips anything that already exists).
#   ruby scripts/add-widget-target.rb
require 'xcodeproj'

project = Xcodeproj::Project.open(File.expand_path('../ios/App/App.xcodeproj', __dir__))

app_target = project.targets.find { |t| t.name == 'App' }
raise 'App target not found' unless app_target

app_group = project.main_group['App']

# 1. New app-target sources (bridge plugin + custom view controller)
%w[AppViewController.swift WidgetBridgePlugin.swift].each do |fname|
  next if app_group.files.any? { |f| f.path == fname }
  ref = app_group.new_file(fname)
  app_target.source_build_phase.add_file_reference(ref)
  puts "added #{fname} to App target"
end

# 2. Widget extension target
widget_name = 'AstroDigWidgetExtension'
if project.targets.none? { |t| t.name == widget_name }
  widget_target = project.new_target(:app_extension, widget_name, :ios, '17.0')

  group = project.main_group.new_group('AstroDigWidget', 'AstroDigWidget')
  swift_ref = group.new_file('AstroDigWidget.swift')
  group.new_file('Info.plist')
  group.new_file('AstroDigWidget.entitlements')
  widget_target.source_build_phase.add_file_reference(swift_ref)

  widget_target.build_configurations.each do |config|
    bs = config.build_settings
    bs['PRODUCT_BUNDLE_IDENTIFIER']         = 'com.jupiterdigital.astrodigios.widgets'
    bs['INFOPLIST_FILE']                    = 'AstroDigWidget/Info.plist'
    bs['GENERATE_INFOPLIST_FILE']           = 'YES'
    bs['INFOPLIST_KEY_CFBundleDisplayName'] = 'AstroDig'
    bs['CODE_SIGN_ENTITLEMENTS']            = 'AstroDigWidget/AstroDigWidget.entitlements'
    bs['CODE_SIGN_STYLE']                   = 'Automatic'
    bs['DEVELOPMENT_TEAM']                  = 'XTC2NB6CTW'
    bs['SWIFT_VERSION']                     = '5.0'
    bs['IPHONEOS_DEPLOYMENT_TARGET']        = '17.0'
    bs['TARGETED_DEVICE_FAMILY']            = '1'
    bs['MARKETING_VERSION']                 = '1.0'
    bs['CURRENT_PROJECT_VERSION']           = '1'
    bs['SKIP_INSTALL']                      = 'YES'
    bs['LD_RUNPATH_SEARCH_PATHS'] = ['$(inherited)', '@executable_path/Frameworks', '@executable_path/../../Frameworks']
  end

  app_target.add_dependency(widget_target)

  embed = app_target.copy_files_build_phases.find { |p| p.name == 'Embed Foundation Extensions' } ||
          app_target.new_copy_files_build_phase('Embed Foundation Extensions')
  embed.symbol_dst_subfolder_spec = :plug_ins
  embed.dst_path = ''
  bf = embed.add_file_reference(widget_target.product_reference)
  bf.settings = { 'ATTRIBUTES' => ['RemoveHeadersOnCopy'] }

  puts "created #{widget_name} target and embedded it in App"
end

project.save
puts 'project saved'
