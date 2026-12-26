#!/usr/bin/env bash
# Optional local CPU translation for Linux x86_64.
set -euo pipefail
cd -- "$(dirname -- "$0")"
if [[ $(uname -sm) != "Linux x86_64" ]]; then
    echo "The offline installer requires Linux x86_64." >&2
    exit 1
fi
dest="${INKDROP_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/inkdrop}/paper-reading-local"
mkdir -p -m 700 -- "$dest/empty"
work=$(mktemp -d "$dest/setup.XXXXXX")
trap 'rm -rf -- "$work"' EXIT
archive="$work/llama.tar.gz"
name=Qwen3-4B-Instruct-2507-Q4_K_M.gguf
model="$work/model.gguf"
if [[ -n ${MODEL_CACHE:-} ]]; then
    cp -- "$MODEL_CACHE/llama.tar.gz" "$archive"
    cp --reflink=auto -- "$MODEL_CACHE/qwen/$name" "$model"
else
    curl -fLSs --retry 3 'https://github.com/ggml-org/llama.cpp/releases/download/b13718/llama-b13718-bin-ubuntu-x64.tar.gz' -o "$archive"
    curl -fL --retry 3 "https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/resolve/a06e946bb6b655725eafa393f4a9745d460374c9/$name" -o "$model"
fi
sha256sum -c <<HASHES
0aeb71e7a2227da4e52ce64b9af50a5eb7d232730f846cd3d586392cbd50e0ff  $archive
3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597  $model
HASHES
tar --extract --gzip --file "$archive" --directory "$work" --strip-components=1 --wildcards \
    '*/llama-completion' '*/libllama-completion-impl.so' '*/libllama-common.so*' '*/libllama.so*' \
    '*/libggml-base.so*' '*/libggml.so*' '*/libggml-cpu-*.so' '*/LICENSE'
mv -f -- "$work"/lib*.so* "$work/llama-completion" "$work/LICENSE" "$model" "$dest/"
install -m 755 read-local "$dest/read-local"
echo "Local CPU translation installed in $dest"
