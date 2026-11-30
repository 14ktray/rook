// Popular Windows apps. Each links to its official site; icons come from the site itself.
// match: words looked for in Windows' installed-programs list to mark the app as installed.
window.APPS = [
  // Reverse engineering & security
  { name: "IDA Pro", dev: "Hex-Rays", cat: "Reverse engineering", site: "https://hex-rays.com/ida-pro", domain: "hex-rays.com", match: ["IDA Pro", "IDA Free", "IDA Home"], about: "The industry-standard disassembler and decompiler for taking apart compiled programs. A free edition (IDA Free) is available too.", price: "Paid · free edition" },
  { name: "Ghidra", dev: "NSA", cat: "Reverse engineering", site: "https://ghidra-sre.org", domain: "ghidra-sre.org", match: ["Ghidra"], about: "Open-source reverse-engineering suite with a disassembler, decompiler and scripting.", price: "Free" },
  { name: "Binary Ninja", dev: "Vector 35", cat: "Reverse engineering", site: "https://binary.ninja", domain: "binary.ninja", match: ["Binary Ninja"], about: "A modern reverse-engineering platform with a clean UI and a powerful API.", price: "Paid · free edition" },
  { name: "x64dbg", dev: "x64dbg", cat: "Reverse engineering", site: "https://x64dbg.com", domain: "x64dbg.com", match: ["x64dbg"], about: "Open-source debugger for Windows programs, 32 and 64-bit.", price: "Free" },
  { name: "HxD", dev: "Maël Hörz", cat: "Reverse engineering", site: "https://mh-nexus.de/en/hxd/", domain: "mh-nexus.de", match: ["HxD"], about: "Fast hex editor for files, disks and memory.", price: "Free" },
  { name: "dnSpyEx", dev: "dnSpyEx", cat: "Reverse engineering", site: "https://github.com/dnSpyEx/dnSpy", domain: "github.com", match: ["dnSpy"], about: ".NET debugger and assembly editor.", price: "Free" },
  { name: "Wireshark", dev: "Wireshark Foundation", cat: "Reverse engineering", site: "https://www.wireshark.org", domain: "wireshark.org", match: ["Wireshark"], about: "See exactly what's going over your network, packet by packet.", price: "Free" },
  { name: "System Informer", dev: "Winsider", cat: "Reverse engineering", site: "https://systeminformer.sourceforge.io", domain: "systeminformer.sourceforge.io", match: ["System Informer", "Process Hacker"], about: "A powerful Task Manager replacement for processes, services and handles.", price: "Free" },
  { name: "Burp Suite", dev: "PortSwigger", cat: "Reverse engineering", site: "https://portswigger.net/burp", domain: "portswigger.net", match: ["Burp Suite"], about: "The web security testing toolkit.", price: "Free · Pro" },
  { name: "Cheat Engine", dev: "Dark Byte", cat: "Reverse engineering", site: "https://www.cheatengine.org", domain: "cheatengine.org", match: ["Cheat Engine"], about: "Memory scanner and debugger for single-player games.", price: "Free" },

  // Development
  { name: "Visual Studio Code", dev: "Microsoft", cat: "Development", site: "https://code.visualstudio.com", domain: "code.visualstudio.com", match: ["Visual Studio Code"], about: "The lightweight code editor everyone uses, with thousands of extensions.", price: "Free" },
  { name: "Visual Studio", dev: "Microsoft", cat: "Development", site: "https://visualstudio.microsoft.com", domain: "visualstudio.microsoft.com", match: ["Visual Studio Community", "Visual Studio Professional", "Visual Studio Enterprise"], about: "Microsoft's full IDE for C#, C++ and .NET.", price: "Free · Paid" },
  { name: "JetBrains Rider", dev: "JetBrains", cat: "Development", site: "https://www.jetbrains.com/rider/", domain: "jetbrains.com", match: ["JetBrains Rider"], about: "Fast cross-platform .NET and game-dev IDE.", price: "Free for personal use" },
  { name: "IntelliJ IDEA", dev: "JetBrains", cat: "Development", site: "https://www.jetbrains.com/idea/", domain: "jetbrains.com", match: ["IntelliJ IDEA"], about: "The Java and Kotlin IDE.", price: "Free · Paid" },
  { name: "Git", dev: "Git", cat: "Development", site: "https://git-scm.com", domain: "git-scm.com", match: ["Git version", "Git"], about: "Version control for your code.", price: "Free" },
  { name: "GitHub Desktop", dev: "GitHub", cat: "Development", site: "https://desktop.github.com", domain: "github.com", match: ["GitHub Desktop"], about: "Git with buttons instead of commands.", price: "Free" },
  { name: "Python", dev: "Python Software Foundation", cat: "Development", site: "https://www.python.org/downloads/", domain: "python.org", match: ["Python 3"], about: "The friendly programming language.", price: "Free" },
  { name: "Node.js", dev: "OpenJS Foundation", cat: "Development", site: "https://nodejs.org", domain: "nodejs.org", match: ["Node.js"], about: "JavaScript outside the browser.", price: "Free" },
  { name: "Docker Desktop", dev: "Docker", cat: "Development", site: "https://www.docker.com/products/docker-desktop/", domain: "docker.com", match: ["Docker Desktop"], about: "Run containers on your PC.", price: "Free for personal use" },
  { name: "Postman", dev: "Postman", cat: "Development", site: "https://www.postman.com/downloads/", domain: "postman.com", match: ["Postman"], about: "Build and test APIs.", price: "Free · Paid" },
  { name: "Notepad++", dev: "Don Ho", cat: "Development", site: "https://notepad-plus-plus.org", domain: "notepad-plus-plus.org", match: ["Notepad++"], about: "Classic fast text and code editor.", price: "Free" },
  { name: "Unity", dev: "Unity Technologies", cat: "Development", site: "https://unity.com/download", domain: "unity.com", match: ["Unity Hub", "Unity "], about: "Game engine behind thousands of games.", price: "Free · Paid" },
  { name: "Unreal Engine", dev: "Epic Games", cat: "Development", site: "https://www.unrealengine.com", domain: "unrealengine.com", match: ["Unreal Engine"], about: "Epic's AAA game engine.", price: "Free" },
  { name: "Godot", dev: "Godot Foundation", cat: "Development", site: "https://godotengine.org", domain: "godotengine.org", match: ["Godot"], about: "Open-source 2D and 3D game engine.", price: "Free" },
  { name: "Roblox Studio", dev: "Roblox", cat: "Development", site: "https://create.roblox.com", domain: "roblox.com", match: ["Roblox Studio"], about: "Build Roblox experiences.", price: "Free" },

  // Creative
  { name: "Blender", dev: "Blender Foundation", cat: "Creative", site: "https://www.blender.org", domain: "blender.org", match: ["Blender"], about: "Free 3D modelling, animation and rendering.", price: "Free" },
  { name: "Adobe Photoshop", dev: "Adobe", cat: "Creative", site: "https://www.adobe.com/products/photoshop.html", domain: "adobe.com", match: ["Adobe Photoshop"], about: "The photo editor.", price: "Subscription" },
  { name: "Adobe Premiere Pro", dev: "Adobe", cat: "Creative", site: "https://www.adobe.com/products/premiere.html", domain: "adobe.com", match: ["Adobe Premiere Pro"], about: "Professional video editing.", price: "Subscription" },
  { name: "DaVinci Resolve", dev: "Blackmagic Design", cat: "Creative", site: "https://www.blackmagicdesign.com/products/davinciresolve", domain: "blackmagicdesign.com", match: ["DaVinci Resolve"], about: "Editing, colour, effects and audio in one app.", price: "Free · Studio" },
  { name: "GIMP", dev: "GIMP", cat: "Creative", site: "https://www.gimp.org", domain: "gimp.org", match: ["GIMP"], about: "Open-source image editor.", price: "Free" },
  { name: "Krita", dev: "Krita Foundation", cat: "Creative", site: "https://krita.org", domain: "krita.org", match: ["Krita"], about: "Digital painting for artists.", price: "Free" },
  { name: "Figma", dev: "Figma", cat: "Creative", site: "https://www.figma.com/downloads/", domain: "figma.com", match: ["Figma"], about: "Design interfaces together.", price: "Free · Paid" },
  { name: "Paint.NET", dev: "dotPDN", cat: "Creative", site: "https://www.getpaint.net", domain: "getpaint.net", match: ["paint.net"], about: "Simple, quick image editing.", price: "Free" },
  { name: "Audacity", dev: "Muse Group", cat: "Creative", site: "https://www.audacityteam.org", domain: "audacityteam.org", match: ["Audacity"], about: "Record and edit audio.", price: "Free" },
  { name: "CapCut", dev: "ByteDance", cat: "Creative", site: "https://www.capcut.com", domain: "capcut.com", match: ["CapCut"], about: "Easy video editing with effects.", price: "Free · Pro" },

  // Streaming & media
  { name: "OBS Studio", dev: "OBS Project", cat: "Streaming & media", site: "https://obsproject.com", domain: "obsproject.com", match: ["OBS Studio"], about: "Record and stream your screen.", price: "Free" },
  { name: "Spotify", dev: "Spotify", cat: "Streaming & media", site: "https://www.spotify.com/download/", domain: "spotify.com", match: ["Spotify"], about: "Music and podcasts.", price: "Free · Premium" },
  { name: "VLC", dev: "VideoLAN", cat: "Streaming & media", site: "https://www.videolan.org/vlc/", domain: "videolan.org", match: ["VLC media player"], about: "Plays every video and audio file.", price: "Free" },
  { name: "Medal", dev: "Medal", cat: "Streaming & media", site: "https://medal.tv", domain: "medal.tv", match: ["Medal"], about: "Clip your best game moments.", price: "Free" },
  { name: "Streamlabs", dev: "Streamlabs", cat: "Streaming & media", site: "https://streamlabs.com", domain: "streamlabs.com", match: ["Streamlabs"], about: "Streaming made simple.", price: "Free · Ultra" },
  { name: "HandBrake", dev: "HandBrake", cat: "Streaming & media", site: "https://handbrake.fr", domain: "handbrake.fr", match: ["HandBrake"], about: "Convert video to any format.", price: "Free" },

  // Social
  { name: "Discord", dev: "Discord", cat: "Social", site: "https://discord.com/download", domain: "discord.com", match: ["Discord"], about: "Voice, video and text with your friends.", price: "Free · Nitro" },
  { name: "Telegram", dev: "Telegram", cat: "Social", site: "https://desktop.telegram.org", domain: "telegram.org", match: ["Telegram Desktop"], about: "Fast, synced messaging.", price: "Free" },
  { name: "WhatsApp", dev: "Meta", cat: "Social", site: "https://www.whatsapp.com/download", domain: "whatsapp.com", match: ["WhatsApp"], about: "Messages and calls.", price: "Free" },
  { name: "Zoom", dev: "Zoom", cat: "Social", site: "https://zoom.us/download", domain: "zoom.us", match: ["Zoom"], about: "Video meetings.", price: "Free · Paid" },
  { name: "Slack", dev: "Salesforce", cat: "Social", site: "https://slack.com/downloads", domain: "slack.com", match: ["Slack"], about: "Team chat.", price: "Free · Paid" },

  // Browsers
  { name: "Google Chrome", dev: "Google", cat: "Browsers", site: "https://www.google.com/chrome/", domain: "google.com/chrome", match: ["Google Chrome"], about: "The world's most used browser.", price: "Free" },
  { name: "Brave", dev: "Brave Software", cat: "Browsers", site: "https://brave.com", domain: "brave.com", match: ["Brave"], about: "Private browser that blocks ads.", price: "Free" },
  { name: "Firefox", dev: "Mozilla", cat: "Browsers", site: "https://www.mozilla.org/firefox/", domain: "mozilla.org", match: ["Mozilla Firefox"], about: "The independent browser.", price: "Free" },
  { name: "Opera GX", dev: "Opera", cat: "Browsers", site: "https://www.opera.com/gx", domain: "opera.com", match: ["Opera GX"], about: "A browser built for gamers.", price: "Free" },
  { name: "Arc", dev: "The Browser Company", cat: "Browsers", site: "https://arc.net", domain: "arc.net", match: ["Arc"], about: "A calmer way to browse.", price: "Free" },

  // Gaming
  { name: "Steam", dev: "Valve", cat: "Gaming", site: "https://store.steampowered.com/about/", domain: "steampowered.com", match: ["Steam"], about: "The biggest PC game store and launcher.", price: "Free" },
  { name: "Epic Games Launcher", dev: "Epic Games", cat: "Gaming", site: "https://store.epicgames.com/download", domain: "epicgames.com", match: ["Epic Games Launcher"], about: "Epic's store, with free games every week.", price: "Free" },
  { name: "Xbox app", dev: "Microsoft", cat: "Gaming", site: "https://www.xbox.com/apps/xbox-app-for-pc", domain: "xbox.com", match: ["Xbox"], about: "PC Game Pass and your Xbox friends.", price: "Free" },
  { name: "EA app", dev: "Electronic Arts", cat: "Gaming", site: "https://www.ea.com/ea-app", domain: "ea.com", match: ["EA app"], about: "EA's games and EA Play.", price: "Free" },
  { name: "Ubisoft Connect", dev: "Ubisoft", cat: "Gaming", site: "https://www.ubisoft.com/en-gb/ubisoft-connect", domain: "ubisoft.com", match: ["Ubisoft Connect"], about: "Ubisoft's games and rewards.", price: "Free" },
  { name: "Battle.net", dev: "Blizzard", cat: "Gaming", site: "https://download.battle.net", domain: "battle.net", match: ["Battle.net"], about: "Blizzard and Call of Duty.", price: "Free" },
  { name: "GOG Galaxy", dev: "GOG", cat: "Gaming", site: "https://www.gog.com/galaxy", domain: "gog.com", match: ["GOG Galaxy"], about: "DRM-free games and every library in one place.", price: "Free" },
  { name: "Playnite", dev: "Playnite", cat: "Gaming", site: "https://playnite.link", domain: "playnite.link", match: ["Playnite"], about: "Open-source library for all your launchers.", price: "Free" },
  { name: "Modrinth App", dev: "Modrinth", cat: "Gaming", site: "https://modrinth.com/app", domain: "modrinth.com", match: ["Modrinth"], about: "Minecraft mods and modpacks.", price: "Free" },
  { name: "Parsec", dev: "Unity", cat: "Gaming", site: "https://parsec.app", domain: "parsec.app", match: ["Parsec"], about: "Play your PC games from anywhere.", price: "Free · Warp" },
  { name: "MSI Afterburner", dev: "MSI", cat: "Gaming", site: "https://www.msi.com/Landing/afterburner/graphics-cards", domain: "msi.com", match: ["MSI Afterburner"], about: "GPU overclocking and the famous FPS overlay.", price: "Free" },
  { name: "Lossless Scaling", dev: "THS", cat: "Gaming", site: "https://store.steampowered.com/app/993090/", domain: "steampowered.com", match: ["Lossless Scaling"], about: "Frame generation and upscaling for any game.", price: "Paid" },

  // Utilities
  { name: "7-Zip", dev: "Igor Pavlov", cat: "Utilities", site: "https://www.7-zip.org", domain: "7-zip.org", match: ["7-Zip"], about: "Open and make zip, 7z and rar files.", price: "Free" },
  { name: "WinRAR", dev: "win.rar", cat: "Utilities", site: "https://www.win-rar.com", domain: "win-rar.com", match: ["WinRAR"], about: "The classic archiver.", price: "Paid (trial)" },
  { name: "PowerToys", dev: "Microsoft", cat: "Utilities", site: "https://learn.microsoft.com/windows/powertoys/", domain: "microsoft.com", match: ["PowerToys"], about: "Power-user tools for Windows.", price: "Free" },
  { name: "Everything", dev: "voidtools", cat: "Utilities", site: "https://www.voidtools.com", domain: "voidtools.com", match: ["Everything"], about: "Find any file instantly.", price: "Free" },
  { name: "ShareX", dev: "ShareX", cat: "Utilities", site: "https://getsharex.com", domain: "getsharex.com", match: ["ShareX"], about: "Screenshots and screen recording.", price: "Free" },
  { name: "Rufus", dev: "Pete Batard", cat: "Utilities", site: "https://rufus.ie", domain: "rufus.ie", match: ["Rufus"], about: "Make bootable USB drives.", price: "Free" },
  { name: "HWiNFO", dev: "REALiX", cat: "Utilities", site: "https://www.hwinfo.com", domain: "hwinfo.com", match: ["HWiNFO"], about: "Every sensor in your PC.", price: "Free" },
  { name: "CPU-Z", dev: "CPUID", cat: "Utilities", site: "https://www.cpuid.com/softwares/cpu-z.html", domain: "cpuid.com", match: ["CPU-Z"], about: "What's inside your PC.", price: "Free" },
  { name: "Malwarebytes", dev: "Malwarebytes", cat: "Utilities", site: "https://www.malwarebytes.com", domain: "malwarebytes.com", match: ["Malwarebytes"], about: "Malware scanning and protection.", price: "Free · Premium" },
  { name: "Bitwarden", dev: "Bitwarden", cat: "Utilities", site: "https://bitwarden.com/download/", domain: "bitwarden.com", match: ["Bitwarden"], about: "Open-source password manager.", price: "Free · Premium" },
  { name: "Proton VPN", dev: "Proton", cat: "Utilities", site: "https://protonvpn.com/download", domain: "protonvpn.com", match: ["Proton VPN"], about: "Private VPN with a free plan.", price: "Free · Plus" },
  { name: "Wallpaper Engine", dev: "Wallpaper Engine Team", cat: "Utilities", site: "https://store.steampowered.com/app/431960/", domain: "wallpaperengine.io", match: ["Wallpaper Engine"], about: "Animated wallpapers.", price: "Paid" },

  // Productivity
  { name: "Notion", dev: "Notion Labs", cat: "Productivity", site: "https://www.notion.com/desktop", domain: "notion.com", match: ["Notion"], about: "Notes, docs and plans in one place.", price: "Free · Paid" },
  { name: "Obsidian", dev: "Obsidian", cat: "Productivity", site: "https://obsidian.md", domain: "obsidian.md", match: ["Obsidian"], about: "Private, linked notes in Markdown.", price: "Free" },
  { name: "Microsoft 365", dev: "Microsoft", cat: "Productivity", site: "https://www.microsoft.com/microsoft-365", domain: "microsoft.com", match: ["Microsoft 365", "Microsoft Office"], about: "Word, Excel, PowerPoint and more.", price: "Subscription" },
  { name: "LibreOffice", dev: "The Document Foundation", cat: "Productivity", site: "https://www.libreoffice.org", domain: "libreoffice.org", match: ["LibreOffice"], about: "Free office suite.", price: "Free" },
  { name: "Claude", dev: "Anthropic", cat: "Productivity", site: "https://claude.ai/download", domain: "claude.ai", match: ["Claude"], about: "Anthropic's AI assistant for your desktop.", price: "Free · Pro" },
];
