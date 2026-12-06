set -eu
failures=0
python3 scripts/check-safety-audit.py || failures=$((failures+1))
python3 verify/smt/run_smt_suite.py --check || failures=$((failures+1))
echo "source-drift $failures" >> "${UPHILL_METRICS:?}"
