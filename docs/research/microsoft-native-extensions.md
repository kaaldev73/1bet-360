# Can I create a native extension for a Microsoft app?

Research date: 2026-10-23. Sources are primary only (Microsoft Learn, code.visualstudio.com, official Microsoft GitHub repos, Microsoft blogs). Page dates (`ms.date`) are noted for roadmap and deprecation claims. Anything not verified against a primary source is marked **[unverified]**.

Context: the developer works on Linux (Omarchy/Arch).

## TL;DR

The short answer depends on which app you mean.

- **Office, Teams and Edge.** Microsoft is pushing these toward web-based extension models. Native code exists only in Windows-only legacy paths (COM, VSTO, XLL), or as a separate native process you talk to (Edge native messaging, or a Teams bot running on your own server).
- **VS Code.** Native code is supported and works on Linux. You can use Node native addons or spawn a native binary, and ship platform-specific VSIX packages.
- **Windows shell, PowerToys Command Palette and Windows Terminal.** These are Windows-only native models. You need Windows to test them.

| App | Extension model(s) | Native code (C/C++/C#/Rust)? | Runs on | Distribution | Build/test from Linux? |
|---|---|---|---|---|---|
| Office (Word/Excel/PowerPoint/Outlook) | Office Add-ins (HTML/JS + Office.js); legacy COM, VSTO, XLL | Not in Office Add-ins. Yes in COM (C++/C#), VSTO (C#/VB, .NET Framework) and XLL (C/C++) | Add-ins: Windows, Mac, iPad, web. COM/VSTO/XLL: **Windows only** | Microsoft Marketplace (AppSource), admin centralized deployment, sideload. COM/VSTO: MSI/ClickOnce | Add-ins: yes, mostly (Node tooling + Office on the web). COM/VSTO/XLL: no, you need Windows + Visual Studio + desktop Office |
| Outlook (new Outlook for Windows) | Outlook web add-ins only | **No.** COM/VSTO are not supported in new Outlook | Windows, Mac, web, mobile | Same as Office Add-ins | Yes, test via Outlook on the web |
| Teams | Tabs (iframes), bots, message extensions, agents; Microsoft 365 Agents Toolkit | Not in the client ("can't use native plugins"). Your bot/service backend can be any language | Teams desktop (Win/Mac), web, mobile. Teams client: **not supported on Linux**, use web | Teams Store, org catalog, custom app upload | Yes. Develop with Node/.NET on Linux, test in Teams on the web and Agents Playground |
| VS Code | Extension API (TS/JS); web extensions | **Yes**: Node native addons (rebuilt for Electron), child processes, WASM | Windows, macOS, Linux, web (web extensions can't run native code) | VS Code Marketplace via `vsce`, platform-specific VSIX (`--target`) | **Yes, fully.** You need Windows/macOS only to test those targets |
| Edge | WebExtensions (Manifest V3) + native messaging host | Host can be any native executable (stdio JSON protocol) | Edge on Windows, macOS, Linux | Microsoft Edge Add-ons (Partner Center); host installed separately | **Yes.** Edge on Linux supports native messaging hosts |
| Windows shell / File Explorer | COM `IExplorerCommand` DLL + MSIX/sparse package (Windows 11 menu); legacy `IContextMenu` | Yes, native COM DLL (C++ is usual; Rust via windows-rs is possible [unverified for shell ext. specifically]) | **Windows only** | MSIX, Store, or your installer + signed sparse package | Code can be cross-compiled [partly unverified], but packaging, signing tools and testing need Windows |
| PowerToys Command Palette | Out-of-proc COM server, WinRT API, MSIX app extension | Yes, .NET (C#) app; COM/WinRT | **Windows only** | Microsoft Store (recommended), WinGet | No. Needs Windows |
| Windows Terminal | JSON fragment extensions (profiles, color schemes) | No plugin API documented; fragments are JSON | **Windows only** | Installer drops JSON, or MSIX app extension | You can author JSON anywhere; testing needs Windows |

---

## 1. Microsoft Office desktop (Word, Excel, PowerPoint, Outlook)

### Extension models

**1a. Office Add-ins (the recommended, cross-platform model)**
- These are web apps: "use familiar web technologies such as HTML, CSS, and JavaScript to extend and interact with Outlook, Excel, Word, PowerPoint, OneNote, and Project". An add-in is an app package (manifest + icons) plus a web app you host over HTTPS ([Office Add-ins overview, ms.date 2026-09-17](https://learn.microsoft.com/en-us/office/dev/add-ins/overview/office-add-ins)).
- Code "runs in the context of a browser or webview control in a sandbox" ([same](https://learn.microsoft.com/en-us/office/dev/add-ins/overview/office-add-ins)). **There is no in-process native code.** Your server side can use any technology ("ASP.NET, PHP, or Node.js") ([same](https://learn.microsoft.com/en-us/office/dev/add-ins/overview/office-add-ins)).
- Platforms: "Office on the web, Windows, Mac, and iPad" ([same](https://learn.microsoft.com/en-us/office/dev/add-ins/overview/office-add-ins)).
- Distribution: your org admin (centralized deployment) or Partner Center → Microsoft Marketplace (formerly AppSource) ([same](https://learn.microsoft.com/en-us/office/dev/add-ins/overview/office-add-ins)). Sideloading is available for testing ([Sideload to Office on the web](https://learn.microsoft.com/en-us/office/dev/add-ins/testing/sideload-office-add-ins-for-testing)).
- Manifest: the overview calls the unified manifest for Microsoft 365 "recommended for most scenarios" ([overview](https://learn.microsoft.com/en-us/office/dev/add-ins/overview/office-add-ins)). The Yeoman generator page (ms.date 2026-06-09) still says the unified manifest "is in preview for Excel, PowerPoint, and Word add-ins. It should not be used for production add-ins" ([Yeoman generator](https://learn.microsoft.com/en-us/office/dev/add-ins/develop/yeoman-generator-overview)). **These two pages conflict.** Check the current status before choosing.
- Excel custom functions (UDFs) can be written in JS/TS. They are not supported on Office on iPad or on volume-licensed perpetual Office 2021 or earlier on Windows ([Custom functions overview, ms.date 2026-09-30](https://learn.microsoft.com/en-us/office/dev/add-ins/excel/custom-functions-overview)).

**1b. VSTO add-ins (C#/VB.NET, Windows only)**
- VSTO add-ins are .NET assemblies loaded by the Office app. They are discovered via registry entries and need the VSTO runtime on end-user machines ([Architecture of VSTO Add-ins](https://learn.microsoft.com/en-us/visualstudio/vsto/architecture-of-vsto-add-ins)). They are deployed via ClickOnce or Windows Installer ([VSTO overview](https://learn.microsoft.com/en-us/visualstudio/vsto/office-solutions-development-overview-vsto)).
- They are locked to .NET Framework: "Microsoft will not be updating VSTO or the COM add-in platform to use .NET Core or .NET 5+" ([Create VSTO Add-ins, ms.date 2021-04-28](https://learn.microsoft.com/en-us/visualstudio/vsto/create-vsto-add-ins-for-office-by-using-visual-studio)).
- "COM and VSTO add-ins are earlier Office integration solutions that run only in Office on Windows" ([Office Add-ins overview](https://learn.microsoft.com/en-us/office/dev/add-ins/overview/office-add-ins)).

**1c. COM add-ins (C++ or .NET Framework, Windows only)**
- These are the same platform class as VSTO: Windows only, not on Mac or web ([overview](https://learn.microsoft.com/en-us/office/dev/add-ins/overview/office-add-ins)). "COM add-ins can also be written with the .NET Framework" ([Create VSTO Add-ins](https://learn.microsoft.com/en-us/visualstudio/vsto/create-vsto-add-ins-for-office-by-using-visual-studio)).
- An Office Add-in can declare an "equivalent" COM add-in so Windows users get the COM version. "COM, VSTO, and XLL add-ins can't be installed on any other platform" ([XLL compatibility page, ms.date 2026-07-24](https://learn.microsoft.com/en-us/office/dev/add-ins/excel/make-custom-functions-compatible-with-xll-udf)).

**1d. XLL add-ins (Excel, C/C++, Windows only)**
- "An XLL file is a type of dynamic link library (DLL) file that can only be opened by Excel. XLL add-in files must be written in C or C++." The comparison table lists XLL UDF supported platforms as **Windows** only ([XLL compatibility page](https://learn.microsoft.com/en-us/office/dev/add-ins/excel/make-custom-functions-compatible-with-xll-udf)).
- The official SDK docs are for the Excel 2013 XLL SDK (C API headers + Visual Studio projects), revised November 2012 ([Excel XLL SDK](https://learn.microsoft.com/en-us/office/client-developer/excel/welcome-to-the-excel-software-development-kit)). The SDK is old, but XLLs are still referenced in current (2026) docs as a supported equivalent.
- Hybrid pattern: you can ship a JS custom-functions add-in that declares an equivalent XLL. "Excel then uses the XLL add-in functions when running on Windows", and JS is used on web and Mac ([same](https://learn.microsoft.com/en-us/office/dev/add-ins/excel/make-custom-functions-compatible-with-xll-udf)).

### New Outlook for Windows: COM/VSTO are not supported

- "VSTO and COM add-ins aren't supported in the new Outlook on Windows. To ensure your add-in continues to work in the new Outlook on Windows, you must migrate your VSTO or COM add-in to an Outlook web add-in." Also: "VSTO and COM add-ins are still supported in classic Outlook on Windows." ([Develop Outlook add-ins for the new Outlook on Windows, ms.date 2026-06-23](https://learn.microsoft.com/en-us/office/dev/add-ins/outlook/one-outlook))
- The same page has a gap table. Most scenarios are "Supported". Message encryption and data sync are "Partially supported", and proofing mail items is "Not currently supported" ([same](https://learn.microsoft.com/en-us/office/dev/add-ins/outlook/one-outlook)).
- Classic Outlook (M365 or retail Office 2021+) "will continue to support the development of new and existing Outlook web add-ins" ([same](https://learn.microsoft.com/en-us/office/dev/add-ins/outlook/one-outlook)).
- Roadmap stages ([Stages of migration to new Outlook for Windows, ms.date 2026-02-23](https://learn.microsoft.com/en-us/microsoft-365-apps/outlook/get-started/guide-product-availability)):
  - Stage 1, opt-in. As of that page date it says "Currently, new Outlook for Windows is in the opt-in stage." GA was August 1, 2024.
  - Stage 2, opt-out. New Outlook is on by default, with "at least 12 months notice before this stage is implemented in managed Enterprise plans."
  - Stage 3, cutover. Users can't switch back, with at least 12 months notice. "Existing installations of classic Outlook through perpetual and subscription licensing will continue to be supported until at least 2029."
  - **[unverified]** I could not confirm on a primary source whether opt-out has begun for any segment as of 2026-10-23. Some Q&A replies mention April 2026, but those are moderator/AI replies, not official. Check the official timeline at aka.ms/newOutlookTimeline (linked from Microsoft's announcements).
- Implication: a new native Outlook extension (COM/VSTO) only reaches classic Outlook, and classic Outlook has a stated support floor of "at least 2029".

### Building and testing from Linux
- **Office Add-ins: mostly yes.**
  - The Yeoman generator is Node.js-based ([Yeoman generator](https://learn.microsoft.com/en-us/office/dev/add-ins/develop/yeoman-generator-overview)).
  - Office on the web works in a browser, and you can sideload manually by uploading the manifest via **Home > Add-ins > More Settings > Upload My Add-in** ([Sideload to Office on the web](https://learn.microsoft.com/en-us/office/dev/add-ins/testing/sideload-office-add-ins-for-testing)).
  - Caveats: the docs only mention Windows and Mac, and say to run `yo office` "in a system prompt (not a bash window)" ([Yeoman generator](https://learn.microsoft.com/en-us/office/dev/add-ins/develop/yeoman-generator-overview)). **Linux is not explicitly listed as a supported dev OS [unverified]**; the dev-cert/sideload helper scripts may not work on Linux.
  - Office desktop does not ship for Linux; the overview's platform list is web, Windows, Mac, iPad ([overview](https://learn.microsoft.com/en-us/office/dev/add-ins/overview/office-add-ins)). Desktop-specific behavior (Windows webview, equivalent COM/XLL) therefore needs a Windows machine or VM.
  - You need a Microsoft 365 subscription or account; Office on the web qualifies ([Yeoman generator prerequisites](https://learn.microsoft.com/en-us/office/dev/add-ins/develop/yeoman-generator-overview)).
- **COM/VSTO/XLL: effectively no.**
  - VSTO uses Visual Studio templates and .NET Framework ([Create VSTO Add-ins](https://learn.microsoft.com/en-us/visualstudio/vsto/create-vsto-add-ins-for-office-by-using-visual-studio)), and Visual Studio is Windows-only (its docs are titled "Visual Studio (Windows)").
  - These add-ins load only into Office on Windows.
  - Running desktop Office under Wine is **[unverified / no primary source]**. Microsoft does not document or support it.

---

## 2. Microsoft Teams

### Extension model
- Teams apps are built from tabs, bots, message extensions and (now emphasized) agents ([Teams platform overview](https://learn.microsoft.com/en-us/microsoftteams/platform/overview)).
- **Tabs** are "client-aware webpages embedded in Microsoft Teams, Outlook, and Microsoft 365. They're simple HTML `<iframe/>` tags". Microsoft says explicitly: "**Teams apps can't use native plugins because they run inside sandboxed iframes.**" ([Tabs, ms.date 2026-08-27](https://learn.microsoft.com/en-us/microsoftteams/platform/tabs/what-are-tabs))
- **Message extensions** are "composed of a web service that you host and an app manifest". They are bot-based (Bot Framework) or API-based (OpenAPI). Microsoft now recommends agents: "Agents provide a more flexible, intelligent, and future-ready experience... We recommend that you explore and build agents." ([Message extensions, ms.date 2026-10-07](https://learn.microsoft.com/en-us/microsoftteams/platform/messaging-extensions/what-are-messaging-extensions)) Samples are provided in .NET, Node.js and Python ([same](https://learn.microsoft.com/en-us/microsoftteams/platform/messaging-extensions/what-are-messaging-extensions)).
- **Native code**: none in the Teams client. Your backend (bot/web service) is your own server, so it can be written in anything that speaks HTTPS and the Bot Framework protocol. Native C/C++/Rust is possible there, but there's no official SDK for those languages [inferred from the samples' language list].

### Microsoft 365 Agents Toolkit (formerly Teams Toolkit)
- "Microsoft 365 Agents Toolkit is an evolution of Teams Toolkit." It covers Teams apps, Copilot agents and Office Add-ins. It is available for VS Code (TS/JS), Visual Studio (.NET) and as a CLI ([Agents Toolkit overview, ms.date 2026-01-26](https://learn.microsoft.com/en-us/microsoftteams/platform/toolkit/overview-agents-toolkit)).
- It includes the **Microsoft 365 Agents Playground**, a local Teams-like simulator for bots and agents that removes "the need for a Microsoft 365 developer tenant, tunneling services like Ngrok, and app/bot registration" ([same](https://learn.microsoft.com/en-us/microsoftteams/platform/toolkit/overview-agents-toolkit)).
- VS Code prerequisites: VS Code, Node.js >= 20, npm, a Microsoft 365 work account and an Azure account ([Install Agents Toolkit](https://learn.microsoft.com/en-us/microsoftteams/platform/toolkit/install-teams-toolkit)). No OS restriction is stated.

### Distribution
- Options are custom app upload (sideload), the org catalog, or the Teams Store. Custom upload must be enabled in the tenant, and "App upload and installation are supported in Teams for desktop and web" ([Upload your custom app, ms.date 2026-10-09](https://learn.microsoft.com/en-us/microsoftteams/platform/concepts/deploy-and-publish/apps-upload)).

### Building and testing from Linux
- **Yes**, with one caveat. The Teams client availability table says "Linux ❌ Teams is no longer supported on Linux", while Web is supported in Edge, Chrome, Firefox and Safari ([Teams client overview, ms.date 2026-07-16](https://learn.microsoft.com/en-us/microsoftteams/get-clients)). Test in Teams on the web or in Agents Playground. Desktop-client and mobile behavior needs a Windows/Mac machine or a phone.

---

## 3. Visual Studio Code

### Extension model
- Extensions are written in TypeScript or JavaScript and run in the Node-based extension host.
- **Web extensions** are the browser variant, with no Node APIs: "Creating child processes or running executables is not possible." The browser "only supports the execution of JavaScript and WebAssembly". Native libraries can be compiled to WASM; for example, vscode-anycode uses tree-sitter compiled to WASM ([Web Extensions](https://code.visualstudio.com/api/extension-guides/web-extensions)).

### Native code options
1. **Spawn a native binary** (Rust/C/C++/Go) from the desktop extension host using Node's `child_process`. The web extension restriction above only applies to the browser runtime, so desktop extensions can do this ([Web Extensions](https://code.visualstudio.com/api/extension-guides/web-extensions), by contrast).
2. **Node native addons** (N-API/node-addon-api, or Rust via napi-rs [third-party, unverified]).
   - "Native modules bundled with (or dynamically acquired for) a VS Code extension must be recompiled" with Electron's `electron-rebuild`.
   - "VS Code Server runs a standard (non-Electron) version of Node.js, which can cause binaries to fail when used remotely". The fix is to "Include (or dynamically acquire) both sets of binaries (Electron and standard Node.js)" ([Supporting Remote Development](https://code.visualstudio.com/api/advanced-topics/remote-extensions)).
   - The docs page does not discuss N-API ABI stability. A VS Code RFC notes that Nan-based modules must be recompiled for each Electron major version, while N-API modules are more forgiving ([microsoft/vscode#177338](https://github.com/microsoft/vscode/issues/177338)). Treat this as a GitHub discussion, not formal docs.
3. **WebAssembly**: works in both desktop and web ([Web Extensions](https://code.visualstudio.com/api/extension-guides/web-extensions)).

### Platform-specific packaging
- "Platform-specific extensions are useful if your extension has platform-specific libraries or dependencies... A common use case is the use of native node modules."
- Targets: `win32-x64`, `win32-arm64`, `linux-x64`, `linux-arm64`, `linux-armhf`, `alpine-x64`, `alpine-arm64`, `darwin-x64`, `darwin-arm64` and `web`. Use `vsce package --target <t>` and `vsce publish --packagePath ...`. A package without a target is the fallback for all platforms ([Publishing Extensions](https://code.visualstudio.com/api/working-with-extensions/publishing-extension)).
- Distribution: Visual Studio Code Marketplace via `vsce` ([same](https://code.visualstudio.com/api/working-with-extensions/publishing-extension)). Open VSX is not mentioned in Microsoft's docs.

### Building and testing from Linux
- **Yes, fully.** VS Code runs on Linux, and tests run via `@vscode/test-cli` / `@vscode/test-electron`, which download and launch VS Code ([Testing Extensions](https://code.visualstudio.com/api/working-with-extensions/testing-extension)).
- Windows/macOS native binaries need cross-compilation or CI runners for those OSes. Rust/Go cross-compile to Windows-GNU is common, but getting this right is your job. See "Building from Linux" below.

---

## 4. Microsoft Edge

### Extension model
- Chromium WebExtensions (Manifest V3). In MV3, "loading and executing remotely hosted code is not permitted" ([Publish an Edge extension, ms.date 2026-05-05](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension)).
- **Native messaging host** ([Native messaging, ms.date 2024-01-09](https://learn.microsoft.com/en-us/microsoft-edge/extensions/developer-guide/native-messaging)):
  - The extension requests the `nativeMessaging` permission and calls `runtime.connectNative` or `runtime.sendNativeMessage`.
  - Edge starts the host as a separate process and communicates over stdin/stdout. Messages are JSON, UTF-8, prefixed with a 32-bit length. The host can send at most 1 MB per message, and Edge can send up to 4 GB.
  - The host is any executable, so C, C++, C# and Rust all work.
  - Registration differs by OS:
    - Windows: registry key `HKCU\Software\Microsoft\Edge\NativeMessagingHosts\<name>`, falling back to the Chromium/Chrome keys.
    - macOS: `/Library/Microsoft/Edge/NativeMessagingHosts/`.
    - **Linux**: `/etc/opt/edge/native-messaging-hosts` (system-wide) or `~/.config/microsoft-edge/NativeMessagingHosts` (per user).
  - "Native apps aren't installed or managed by Microsoft Edge". You either bundle the host with your installer, or the store extension prompts the user to install it.

### Distribution
- Microsoft Edge Add-ons via Partner Center. Certification "can take up to seven business days" ([Publish](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension)).
- For development, sideload via `edge://extensions` → Developer mode → Load unpacked ([Native messaging](https://learn.microsoft.com/en-us/microsoft-edge/extensions/developer-guide/native-messaging)).
- The published extension ID may differ from the sideloaded one, so update `allowed_origins`. If the extension is also in the Chrome Web Store, list both IDs ([same](https://learn.microsoft.com/en-us/microsoft-edge/extensions/developer-guide/native-messaging)).

### Building and testing from Linux
- **Yes.** Edge on Linux supports native messaging (Linux manifest paths are documented above). The same extension and host design also works for Chrome.
- Testing the Windows host (registry registration, `O_BINARY` stdio mode, `--parent-window` argument) needs Windows ([same](https://learn.microsoft.com/en-us/microsoft-edge/extensions/developer-guide/native-messaging)).

---

## 5. Windows shell / File Explorer extensions

### Extension model
- Windows 11's modern context menu: "Windows 11 apps extend the modern File Explorer context menu by implementing IExplorerCommand and registering the command with app identity. This applies to packaged desktop apps and to unpackaged Win32 apps that use a sparse package." ([Add a File Explorer context menu command, ms.date 2026-07-16](https://learn.microsoft.com/en-us/windows/apps/desktop/modernize/integrate-packaged-app-with-file-explorer))
- How it fits together:
  - "A native DLL implements one or more COM classes that expose IExplorerCommand". "C++ is the usual choice".
  - The DLL is registered via `windows.comServer`, and the command via `desktop4:FileExplorerContextMenus` in the package manifest.
  - "The DLL architecture must match the File Explorer architecture that loads it."
  - Source: [same](https://learn.microsoft.com/en-us/windows/apps/desktop/modernize/integrate-packaged-app-with-file-explorer).
- Legacy `IContextMenu` extensions still work but only appear under **Show more options** (the Windows 10 menu). "Apps extend the menu with IExplorerCommand + app identity." The blog post is dated July 19, 2021 ([Windows Developer Blog](https://blogs.windows.com/windowsdeveloper/2021/07/19/extending-the-context-menu-and-share-dialog-in-windows-11/)).
- **Sparse package / packaging with external location**, for apps with an existing non-MSIX installer ([Grant package identity, ms.date 2026-10-03](https://learn.microsoft.com/en-us/windows/apps/desktop/modernize/grant-identity-to-nonpackaged-apps)):
  - You build an identity-only MSIX with `MakeAppx.exe pack ... /nv` and sign it with `SignTool.exe`. Both tools come from the Windows SDK.
  - It must be signed with a certificate trusted on the target machine. Self-signed is fine for development if you import it into Trusted People. Production needs a real certificate, for example from an IT department or Azure Trusted Signing.
  - The installer registers it with `Add-AppxPackage -ExternalLocation`.
  - `AllowExternalContent` requires Windows build 10.0.19041 or later.

### Native code
- Yes. This model is native by definition (an in-process COM DLL).
- Rust can implement COM interfaces via `windows-core`'s `#[implement]` macro ([microsoft/windows-rs](https://github.com/microsoft/windows-rs)). I found no Microsoft doc showing a Rust `IExplorerCommand` shell extension **[unverified]**.

### Distribution
- MSIX (sideload or Microsoft Store), or your own installer plus a signed sparse package ([Grant package identity](https://learn.microsoft.com/en-us/windows/apps/desktop/modernize/grant-identity-to-nonpackaged-apps)).

### Building and testing from Linux
- **Testing requires Windows.** Explorer is the host, and you may need to restart it or sign out after registering ([context menu doc](https://learn.microsoft.com/en-us/windows/apps/desktop/modernize/integrate-packaged-app-with-file-explorer)).
- Packaging and signing use Windows SDK tools (MakeAppx, SignTool) and PowerShell `Add-AppxPackage` ([Grant package identity](https://learn.microsoft.com/en-us/windows/apps/desktop/modernize/grant-identity-to-nonpackaged-apps)).
- Cross-compiling the DLL from Linux (MinGW, or Rust `x86_64-pc-windows-gnu`) may be possible, but Microsoft doesn't document it. See "Building from Linux".

---

## 6. PowerToys (Run plugins / Command Palette) and Windows Terminal

### PowerToys Command Palette
- PowerToys Run docs now say: "PowerToys Run is getting an upgrade to v2! Check out the Command Palette, PowerToys Run's evolution." ([PowerToys Run, ms.date 2026-09-14](https://learn.microsoft.com/en-us/windows/powertoys/run)) The Run docs no longer describe third-party plugin authoring, and I did not research the legacy Run plugin model further.
- Command Palette extensions are "standalone .NET applications that communicate with Command Palette through a WinRT API". Each runs in its own process as an out-of-proc COM server, and is registered via `.appxmanifest` as a `windows.appExtension` named `com.microsoft.commandpalette` ([Command Palette extensibility, ms.date 2026-04-10](https://learn.microsoft.com/en-us/windows/powertoys/command-palette/extensibility-overview)).
- Distribution: Microsoft Store (recommended; needs a Partner Center account and an MSIX) or WinGet with the `windows-commandpalette-extension` tag ([Publish Command Palette extensions, ms.date 2026-06-04](https://learn.microsoft.com/en-us/windows/powertoys/command-palette/publish-extension)).
- Linux: **no**. Windows only; you need Windows to run and test.

### Windows Terminal
- JSON fragment extensions "add new profiles to users' settings or even modify certain existing profiles" and add color schemes. Since Terminal 1.24 they can also ship images and pixel shaders ([JSON fragment extensions, ms.date 2025-11-10](https://learn.microsoft.com/en-us/windows/terminal/json-fragment-extensions)).
- They are delivered as files in `%ProgramData%` or `%LocalAppData%\Microsoft\Windows Terminal\Fragments\{app}\`, or via an MSIX `windows.appExtension` named `com.microsoft.windows.terminal.settings` ([same](https://learn.microsoft.com/en-us/windows/terminal/json-fragment-extensions)).
- No native plugin API is documented on that page. A profile's `commandline` can launch any native program you write.
- Linux: you can author the JSON there; testing needs Windows.

---

## Building from Linux (Omarchy/Arch)

**Works natively on Linux:**
- VS Code extensions, including native addons and binaries for `linux-x64` and `linux-arm64` ([publishing targets](https://code.visualstudio.com/api/working-with-extensions/publishing-extension)).
- Edge extensions with a Linux native messaging host ([native messaging](https://learn.microsoft.com/en-us/microsoft-edge/extensions/developer-guide/native-messaging)).
- Office Add-ins and Teams apps (Node tooling), tested in Office/Teams on the web ([sideload](https://learn.microsoft.com/en-us/office/dev/add-ins/testing/sideload-office-add-ins-for-testing), [Teams clients](https://learn.microsoft.com/en-us/microsoftteams/get-clients)).
- .NET SDK (for Teams/agent backends, or C# logic). Microsoft lists archlinux.org and the AUR as package sources ([Install .NET on Linux, ms.date 2026-04-23](https://learn.microsoft.com/en-us/dotnet/core/install/linux)).

**Cross-compiling native Windows code from Linux:**
- Rust: the `windows`, `windows-sys` and `windows-core` crates provide Windows API and COM bindings ([microsoft/windows-rs](https://github.com/microsoft/windows-rs)). I found **no official Microsoft guide** for cross-compiling from Linux.
  - An old windows-rs issue reported proc-macro failures when cross-compiling from Linux ([windows-rs#143](https://github.com/microsoft/windows-rs/issues/143)).
  - A windows-app-rs issue reported link failures against the Windows App Runtime from WSL/MinGW ([windows-app-rs#41](https://github.com/microsoft/windows-app-rs/issues/41)).
  - Treat Linux→Windows cross-compilation as **feasible but unsupported/unverified**, and prove it with a spike.
- C/C++ via MinGW-w64 or clang targeting MSVC: no Microsoft primary source **[unverified]**.
- MSVC, Visual Studio, VSTO templates and the Windows SDK packaging tools (MakeAppx, SignTool) are Windows tools ([Grant package identity](https://learn.microsoft.com/en-us/windows/apps/desktop/modernize/grant-identity-to-nonpackaged-apps), [VSTO](https://learn.microsoft.com/en-us/visualstudio/vsto/create-vsto-add-ins-for-office-by-using-visual-studio)).

**Testing Windows-only targets:**
- You need a real Windows environment: a VM (QEMU/KVM, VirtualBox), a spare PC, or Windows CI runners.
- Microsoft's old Windows dev-VM download URL (`developer.microsoft.com/.../virtual-machines/`) now returns a 301 redirect to the general Windows developer tools page. That page lists no VM downloads ([Windows developer tools, ms.date 2026-06-05](https://learn.microsoft.com/en-us/windows/dev-environment/)). **Assume no free prebuilt Microsoft dev VM is available [verified only by the redirect; no official retirement notice found].** Budget for a Windows license or evaluation ISO.
- Wine: Microsoft does not document or support running desktop Office, Visual Studio or Explorer shell extensions under Wine. **Do not plan on it [no primary source].**
- Office desktop and the Teams desktop client: neither is available for Linux ([Office platforms](https://learn.microsoft.com/en-us/office/dev/add-ins/overview/office-add-ins), [Teams](https://learn.microsoft.com/en-us/microsoftteams/get-clients)).

---

## Open questions to decide

1. **Which app?** Office (and which host: Excel, Word, Outlook...), Teams, VS Code, Edge, Windows Explorer, or PowerToys? This choice decides most of the answer.
2. **What must the extension do?** UI in the host (ribbon, task pane, context menu, sidebar)? Read or modify documents, mail or files? Call local hardware, files or OS APIs? Run heavy computation?
   - If it needs local OS access, only VS Code, Edge (via a native host), Windows shell and Command Palette allow it.
   - Office, Outlook and Teams sandbox you to web APIs plus your own server.
3. **Why "native"?** Is it for performance, reusing an existing C/C++/Rust library, OS integration, or offline use?
   - Reusing a library may work via WASM (VS Code web, Office Add-ins in a webview **[WASM in Office webviews: unverified]**) or via a server-side component.
4. **Does it have to work cross-platform** (Windows, Mac, web, mobile, Linux)? Or is a Windows-only extension for classic Office/Outlook acceptable?
   - COM, VSTO and XLL are Windows-only and are excluded from new Outlook.
   - Classic Outlook support is "until at least 2029" ([source](https://learn.microsoft.com/en-us/microsoft-365-apps/outlook/get-started/guide-product-availability)).
5. **Who are the users, and how will it be distributed?** Options: personal use (sideload), one organization (admin/centralized deployment, org catalog), or public (Marketplace / AppSource, Teams Store, Edge Add-ons, VS Code Marketplace, Microsoft Store/WinGet). Public stores add certification, privacy policy and signing work.
6. **Do you have the accounts?** Microsoft 365 work/dev tenant (Office/Teams sideloading, Agents Toolkit), Azure (bots), Partner Center (Edge, Store, Marketplace), a code-signing certificate (MSIX / sparse packages).
7. **Are you willing to run Windows?** A Windows VM or CI runner is mandatory for COM/VSTO/XLL, Explorer extensions, Command Palette, Terminal, and desktop-client validation of Office/Teams. Staying 100% on Linux narrows the choice to VS Code, Edge, and web-based Office/Teams add-ins.
8. **Languages?** TypeScript only, or do you specifically want C#, C++ or Rust? (C# fits VSTO, Command Palette and .NET backends. C++ fits XLL and shell extensions. Rust fits a VS Code/Edge native helper, plus Windows COM [unverified for shell extensions].)
