# Vendored front-end libraries

Unmodified copies from the npm packages, served by `web.js` under `/app/vendor/`. The website uses the same three.js file as the app.

| File | Source (npm package and path) | SHA-256 |
| --- | --- | --- |
| `three-0.128.0.min.js` | `three@0.128.0` `build/three.min.js` | `9274bbcec8d96168626c732b5d31c775aa8cfb7eaa0599bec0c175908a2c1ce2` |
| `three-0.128.0.OrbitControls.js` | `three@0.128.0` `examples/js/controls/OrbitControls.js` | `02bb4ade710f3e607329e37a21f098bc3ac70eb6e33daf8a65e79f4db785e7b2` |
| `three-0.128.0.Sky.js` | `three@0.128.0` `examples/js/objects/Sky.js` | `c9d42cfe17d1ac3390b8cf7849e9580b50409ec14000cfd0f91a81b98bb7042f` |
| `three-0.128.0.GLTFLoader.js` | `three@0.128.0` `examples/js/loaders/GLTFLoader.js` | `5c15967ba830918a9caea6338712c994c354bccd4edc4569bde411c3ec06a3e6` |
| `three-0.128.0.GLTFExporter.js` | `three@0.128.0` `examples/js/exporters/GLTFExporter.js` | `a228cae09518e5034600a1aec65c3b3453f706f8943e542721c63c5e5727499c` |
| `supabase-js-2.121.0.js` | `@supabase/supabase-js@2.121.0` `dist/umd/supabase.js` | `4ec3b7e87b1e41c3b11e62ff3a5a066bb8f35cc18a9f06ea97e03ed58952b782` |

Both libraries are MIT licensed; see the `.LICENSE` files.

To update one: `npm pack <package>@<version>`, copy the file here with the version in its name (browsers cache these for a week, so the name must change), update the path in `app/index.html` and `site/index.html`, update this table and delete the old file.
