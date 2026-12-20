cask "companiondesk" do
  version "0.1.0"
  sha256 :no_check

  arch arm: "arm64", intel: "x64"
  url "https://github.com/NinadHirani/CompanionDesk/releases/download/v#{version}/CompanionDesk-#{version}-#{arch}.dmg"
  name "CompanionDesk"
  desc "Local-first personal AI desktop operator"
  homepage "https://github.com/NinadHirani/CompanionDesk"

  app "CompanionDesk.app"

  postflight do
    system_command "/usr/bin/xattr",
                   args: ["-cr", "#{appdir}/CompanionDesk.app"],
                   sudo: false
  end

  zap trash: [
    "~/Library/Application Support/CompanionDesk",
    "~/Library/Preferences/app.companiondesk.assistant.plist",
  ]
end
