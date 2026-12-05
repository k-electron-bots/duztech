#!/bin/bash
# 32-bit gcc toolchain without root: extract Ubuntu 22.04 (jammy) lib32/i386 debs into ~/m32.
set -e
M=~/m32; mkdir -p $M /tmp/deb && cd /tmp/deb
B=http://archive.ubuntu.com/ubuntu/pool/main
curl -sO $B/g/glibc/libc6-i386_2.35-0ubuntu3.18_amd64.deb
curl -sO $B/g/glibc/libc6-dev-i386_2.35-0ubuntu3.18_amd64.deb
curl -sO "$B/g/gcc-11/lib32gcc-11-dev_11.4.0-1ubuntu1~22.04.3_amd64.deb"
curl -sO "$B/g/gcc-11/lib32stdc++-11-dev_11.4.0-1ubuntu1~22.04.3_amd64.deb"
curl -sO "$B/g/gcc-12/lib32gcc-s1_12.3.0-1ubuntu1~22.04.3_amd64.deb"
curl -sO "$B/g/gcc-12/lib32stdc++6_12.3.0-1ubuntu1~22.04.3_amd64.deb"
for d in *.deb; do dpkg -x "$d" $M; done
# absolute-path linker scripts must point into $M
printf 'OUTPUT_FORMAT(elf32-i386)\nGROUP ( %s/lib32/libc.so.6 %s/usr/lib32/libc_nonshared.a  AS_NEEDED ( %s/lib32/ld-linux.so.2 ) )\n' $M $M $M > $M/usr/lib32/libc.so
rm -f $M/usr/lib32/libm.so; printf 'OUTPUT_FORMAT(elf32-i386)\nGROUP ( %s/lib32/libm.so.6 )\n' $M > $M/usr/lib32/libm.so
echo "-m32 -B$M/usr/lib32 -B$M/usr/lib/gcc/x86_64-linux-gnu/11/32 -L$M/usr/lib32 -L$M/usr/lib/gcc/x86_64-linux-gnu/11/32 -L$M/lib32 -isystem $M/usr/include/x86_64-linux-gnu -isystem /usr/include/x86_64-linux-gnu -isystem $M/usr/include/x86_64-linux-gnu/c++/11/32" > $M/flags
# i386 libcurl chain for 32-bit steamcmd: resolve Depends of libcurl4 from the jammy i386 Packages index (see README)
