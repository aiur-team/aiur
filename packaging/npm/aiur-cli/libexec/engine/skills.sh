run_skills() {
  if [ "$#" -ne 1 ] || [ "$1" != install ]; then
    echo "Usage: aiur skills install" >&2
    return 64
  fi
  "${AIUR_JS_RUNTIME:-node}" "$engine_dir/install-skills.cjs"
}
