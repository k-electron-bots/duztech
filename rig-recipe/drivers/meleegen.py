import sys
# meleegen.py NAME PITCH YAW BTN_AT_300 [rows]
name,pitch,yaw,btn=sys.argv[1],sys.argv[2],sys.argv[3],int(sys.argv[4])
rows=int(sys.argv[5]) if len(sys.argv)>5 else 400
out=[]
for i in range(rows):
    b=btn if i==300 else 0
    out.append("0,0,0,%s,%s,%s,10"%(b,pitch,yaw))
open('/tmp/in-%s.csv'%name,'w').write("\n".join(out)+"\n")
