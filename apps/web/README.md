# web

React + TypeScript + Vite の SPA。devcontainer の中で、このディレクトリで作業する。

```sh
npm install
npm run dev        # http://localhost:5173（/api は http://localhost:8787 の api に中継）
npm run typecheck && npm run lint && npm test && npm run build
npm run gen:api    # ../api/openapi.json から src/api/schema.d.ts を生成
```

- **型は api から生成する**。api の定義を変えたら、`apps/api` で `uv run python scripts/export_openapi.py` を実行して `openapi.json` を更新し、ここで `npm run gen:api`。CI は、api の `openapi.json` が最新か、生成した型がずれていないかを確かめる。
- 開発中は、api を `uv run pywrangler dev`（`apps/api`）で起動しておく。api は `DEV_NO_AUTH` のとき、`localhost` からの `X-Dev-Email` ヘッダーで別のユーザーとして動く。画面の右下の「開発用」の欄が、これを切り替える（開発用のビルドだけ。本番のビルドには出ない）。
- 画面は日本語。スマホ幅と PC 幅、ライトとダークで確かめる。
- TypeScript は 5.9 に固定している（`openapi-typescript` が 5.x を要求するため。上げるときは、これと `typescript-eslint` の対応を確かめる）。
- 本番では、api の Worker がこのビルド結果（`dist`）も配る（`apps/api/wrangler.jsonc` の `assets`）。同じホスト名で、`/api/*` だけを api に渡し、それ以外は静的ファイル。SPA なので、知らないパスには `index.html` を返す。
- 本番と同じ形で確かめるときは、`npm run build` のあと、`apps/api` で `uv run pywrangler dev` を起動して http://localhost:8787 を開く（本番のビルドなので、開発用の欄は出ない。ユーザーは `.dev.vars` の `DEV_EMAIL`）。
