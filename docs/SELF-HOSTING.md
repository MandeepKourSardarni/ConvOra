# Optional: your own translation server

Convora does not need this. It can improve quality, especially for Punjabi.

`docker compose -f self-host/docker-compose.yml up -d` starts both servers on your computer:

- **LibreTranslate** at `http://localhost:5000`. Choose Settings, Translation engine, My LibreTranslate server.
- **Ollama** at `http://localhost:11434/v1`. Download a multilingual model with `docker compose -f self-host/docker-compose.yml exec ollama ollama pull MODEL`, choose My AI model, and enter the same name.

By default Ollama accepts requests from any website you open. In the compose file, replace `*` with your own address, such as `https://YOUR-USERNAME.github.io`.

A page opened over https may only call `localhost` or another https address. To use the server from a phone, put it behind https, for example with Caddy or a private tunnel, and protect it with a password or key. Paid OpenAI-compatible services work the same way; they charge you, and many block direct calls from browsers.
