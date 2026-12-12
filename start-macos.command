#!/bin/zsh
cd -- "${0:A:h}" || exit 1
python3 server.py
result=$?
if (( result != 0 )); then
  print "启动失败，请检查是否已安装 Python 3，并查看上方错误。"
  read "?按 Enter 关闭…"
fi
exit $result
