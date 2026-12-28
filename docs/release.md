# リリースと自動更新

## 自動更新の仕組み

- 新しいリリースが見つかると、画面の上の知らせに「更新する」を出す。
- 「更新する」を押すと、`download_update` が `latest.json` を読み、更新ファイルをダウンロードして署名を確かめる。署名の公開鍵は `src-tauri/tauri.conf.json` の `plugins.updater.pubkey` に置く。
- 入れ替えは、すべてのウィンドウが閉じてアプリが終わるとき (`RunEvent::Exit`) に、`src-tauri/src/updater.rs` が行う。
- 署名には版の番号も含める (`requireSignedVersion`)。古い版のファイルを新しい版と偽っても、入れ替えない。
- 「更新する」は、インストーラーやパッケージから入れたアプリだけに出す。

この署名は更新ファイルのためのもので、macOS の公証と Windows のコード署名の代わりにはならない。

## 署名の鍵の準備

最初に 1 回だけ行う。

1. 鍵を作り、公開鍵 (`~/.tauri/rsfiler.key.pub`) の中身を `plugins.updater.pubkey` に書く。

   ```bash
   mkdir -p ~/.tauri
   npx tauri signer generate -w ~/.tauri/rsfiler.key
   ```

2. 秘密鍵 (`~/.tauri/rsfiler.key`) の控えを取る。鍵のファイルとパスワードは、別の場所に置く。
3. GitHub の Settings の Environments で `release` を作る。
   - Required reviewers に自分を加える。
   - Deployment branches and tags を Selected branches and tags にして、タグの `v*` だけを許す。
4. 秘密鍵とパスワードを `release` に登録する。2 つ目のコマンドは、値を聞く。

   ```bash
   gh secret set TAURI_SIGNING_PRIVATE_KEY --env release < ~/.tauri/rsfiler.key
   gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD --env release
   ```

秘密鍵かパスワードを失うと、配ったアプリに更新を届けられない。利用者は、新しい鍵のアプリを手で入れ直すことになる。

## リリースの手順

1. `package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml` の版を上げて、`main` に push する。
2. タグ `vX.Y.Z` を push する。タグの版は、`tauri.conf.json` の版にそろえる。
3. Actions の Release のページで、`release` への実行を承認する。
4. できた下書きのリリースに `latest.json` があり、`platforms` に Linux、Windows、macOS がそろっていることを確かめる。
5. 下書きを公開する。公開するまで、更新は届かない。

鍵が無いときは、ワークフローが始めに止まる。手動実行 (`workflow_dispatch`) は、鍵を使わず、署名もしない。
