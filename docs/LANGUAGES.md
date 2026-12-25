# Language packs

Each language needs two models, to and from English. Any two languages can then be combined.

Edit `models.config.json`, push, and the workflow publishes the new packs. Users download only what their languages need.

| Code | Language | Approximate size, both directions |
| --- | --- | --- |
| `zh` | Mandarin (Simplified) | 75 MB |
| `hi` | Hindi | 30 MB |
| `fr` | French | 52 MB |
| `es` | Spanish | 52 MB |
| `ja`, `ko` | Japanese, Korean | 75 MB each |
| `ar`, `de`, `pt`, `it` | Arabic, German, Portuguese, Italian | 51 to 53 MB each |
| `ru` | Russian | 39 MB |
| `bn`, `ta` | Bengali, Tamil | 30 MB each |
| `ur`, `zh_hant` | Urdu, Traditional Chinese | shown when downloaded |

Sizes are from Mozilla's published files and change when Mozilla updates a model. GitHub Pages sites should stay under 1 GB, and very large sites can exceed the publishing time limit, so add languages a few at a time.
