"""Rebuild with Python, Pillow and PyMuPDF from the three original sheets.
Coordinates are on 1200px (ground) and 1050px (upper) reference renders.
Door tokens give edge and optional absolute coordinate along that edge.
Unmarked openings use the midpoint of the inferred access edge.
"""
import json
from pathlib import Path
import pymupdf
from PIL import Image, ImageDraw

span = 110.65
objects = []
floors = []
out = Path("public/svit")
out.mkdir(parents=True, exist_ok=True)


def add(kind, name, x, y, w, h, **extra):
    objects.append(dict(id=f"sv{level}-{len(objects)}", floorId=fid, type=kind,
                        name=name, x=round(x, 3), y=round(y, 3),
                        w=round(w, 3), h=round(h, 3), **extra))


def rect(kind, a, b, c, d, name=""):
    add(kind, name, X(a), Y(b), X(c)-X(a), Y(d)-Y(b))


def room(a, b, c, d, name, doors):
    kind = ("restroom" if any(t in name.lower() for t in ("wash", "toilet", "rest room"))
            else "lab" if "Lab" in name else "room")
    rect(kind, a, b, c, d, name)
    objects[-1]["explicitWindows"] = True
    for token in doors.split():
        side = token[0]
        v = float(token[1:]) if token[1:] else None
        length = .9 if kind == "restroom" else 1.1
        if side in "LR":
            add("door", "D", X(a if side == "L" else c)-.18,
                Y(v or (b+d)/2)-length/2, .36, length, doorSwing="in", inferred=v is None)
        else:
            add("door", "D", X(v or (a+c)/2)-length/2,
                Y(b if side == "T" else d)-.18, length, .36, doorSwing="in", inferred=v is None)
    # Distribute the scheduled 1.40 m windows within exterior bays.
    for edge, start, end, vertical in [
        (a == left, Y(b), Y(d), True), (c in (right, wing), Y(b), Y(d), True),
        (b == top, X(a), X(c), False), (d in (bottom, elbow), X(a), X(c), False)
    ]:
        if not edge or end-start < 3:
            continue
        count = max(1, round((end-start)/4))
        for i in range(count):
            mid = start+(end-start)*(i+.5)/count
            if vertical:
                add("window", "", X(a if a == left else c)-.07, mid-.7, .14, 1.4)
            else:
                add("window", "", mid-.7, Y(b if b == top else d)-.07, 1.4, .14)


def band(start, end, bounds, names, doors, vertical=False):
    names, doors = names.split("|"), doors.split("|")
    assert len(names) == len(doors) == len(bounds)-1
    for a, b, name, door in zip(bounds, bounds[1:], names, doors):
        room(*( (start,a,end,b) if vertical else (a,start,b,end) ), name, door)


def passage(*boxes):
    for box in boxes:
        rect("corridor", *box)


def court(a,b,c,d):
    rect("obstacle", a,b,c,d,"O.T.S.")


def extend_library(a,b,c,d,e,f):
    library = next(o for o in reversed(objects) if o["name"].startswith("Library"))
    library.update(w=round(X(e)-X(a),3),h=round(Y(f)-Y(b),3),
                   points=[[X(x),Y(y)] for x,y in [(a,b),(e,b),(e,f),(c,f),(c,d),(a,d)]])
    for y in range(d+9,f-4,21):
        add("window","",X(e)-.07,Y(y)-.7,.14,1.4)


def ground():
    passage((213,129,946,138),(287,138,946,147),(287,147,299,227),
            (379,147,398,227),(287,227,1013,246),(918,147,946,227),
            (885,202,1013,227),(475,61,505,129),(361,246,398,417),
            (213,397,361,418),(280,418,299,766),(380,418,398,766),
            (280,766,398,794),(398,749,465,787),(280,226,287,246))
    rect("lobby",398,314,465,372)
    rect("lobby",398,246,512,314)
    bx, by, tx, ty = X(465),Y(417),X(572),Y(314)
    add("entrance","Main Entrance",bx,ty,tx-bx,by-ty,
        points=[[bx,ty],[tx,ty],[bx,by]])
    rect("entrance",475,61,505,75,"West Gate")
    rect("entrance",998,202,1013,227,"North Gate")
    rect("entrance",454,749,465,787,"East Gate")
    band(61,86,[213,251,287],"QPDS|Pantry","B245|B258")
    room(213,86,260,138,"Principal Chamber 016","R132")
    room(260,86,287,138,"Reception","B282 L132")
    room(287,61,359,109,"Board Room","B354")
    band(109,129,[287,320,359,393],"Secretary Chamber|Waiting Room 1|Waiting Room 2","B314|B325|B364")
    room(359,61,393,109,"Director Room","B386")
    room(393,61,430,80,"Service Room","B405")
    room(393,80,430,129,"Dining Room","B")
    band(75,129,[430,452,475],"Boys Washroom|Girls Washroom","B449|B456")
    band(61,129,[505,568,715,864,946],"Gymnasium and Fitness 019|ISE Lab 020A / 020B|Computer Center 021|Library Information Center","L119|B564 B712|B860|B945")
    extend_library(864,61,946,129,1013,202)
    room(213,138,287,226,"Training and Placement 015","R221")
    court(299,147,361,226)
    polygon("obstacle","",[(361,147),(379,214),(361,226)])
    room(398,147,568,228,"Administrative Office","L205")
    band(147,187,[568,605,646],"UPS Room|Girls Washroom C","T601|T641")
    band(187,228,[568,605,646],"Medical Room|Washroom C","B600|B642")
    room(213,226,287,314,"Entrepreneurship and Innovation","R241")
    room(287,246,361,314,"Department of Mathematics","T358")
    band(246,314,[512,564,823,878,936,1013],"Room 026|Swamy Vivekananda Main Seminar Hall|Geology Lab|Survey Lab|BMT Lab","T560|T695 T803|T875|T883|T1008")
    room(213,314,280,397,"Washroom B","B219")
    room(324,372,361,397,"Generator Room","R391")
    band(418,454,[213,240,280],"Chemistry Store|Dark Room","B|R449")
    room(213,454,280,602,"Department of Chemistry Lab 006","R597")
    band(602,639,[213,241,280],"HOD Chemistry|Chemistry Faculty Room","B239 T239|T246")
    band(639,677,[213,241,280],"HOD Physics|Physics Faculty Room","B239|B246")
    room(213,677,280,824,"Department of Physics Lab 005","R681")
    band(824,861,[213,238,280],"Physics Store|Language Lab 007 Annex","T219|R828")
    band(418,462,[299,343,380],"CSE Research Centre|NCC Room","T338|T376")
    room(343,462,380,496,"Store Room","L487")
    passage((299,462,343,496))
    court(299,496,380,719)
    band(398,465,[372,418,491,714,749],"Vice Principal|Relay and High Voltage Lab 002|Sports Room 003|Washroom A","L413|L488|L522 L709|L719",True)
    room(398,787,465,861,"Railway Skills Development Lab","T401")
    band(794,861,[280,354,398],"Language Lab 007|Room 008","T350|T358")

def polygon(kind, name, vertices, **fields):
    points = [[X(x),Y(y)] for x,y in vertices]
    xs, ys = zip(*points)
    add(kind,name,min(xs),min(ys),max(xs)-min(xs),max(ys)-min(ys),points=points,**fields)



def first():
    passage((256,87,799,102),(256,102,266,167),(332,102,347,167),
            (256,167,347,185),(347,158,491,185),(491,169,799,185),
            (775,102,799,169),(318,185,347,326),(240,305,318,326),
            (250,326,265,613),(333,326,347,613),(250,613,347,638),
            (240,238,250,305))
    room(194,31,256,95,"Room 123","R89")
    band(31,87,[256,311,372,391,410,435,486,548,610,671,732,799],
         "Platonic Railway R&D Lab|Cyber Signal Lab 2|Faculty Washroom 1|Faculty Washroom 2|Gents Washroom|AIML Railways R&D Lab|Sudha Murthi Hall|Chanakya Hall|Ratan Tata Hall|CNR Rao Hall|Library",
         "B305|B366|B|B|B429|B441|B542|B604|B665|B726|B739")
    extend_library(732,31,799,87,857,185)
    court(266,102,332,167)
    band(102,158,[347,395,491],"CSE Faculty Room 2|Dr. Vikram Sarabhai Computer Lab 133","B353|B401")
    room(491,102,522,169,"Washroom Lobby","B516")
    band(522,554,[102,134,169],"Girls Rest Room|Gents Rest Room","L|L",True)
    room(194,95,256,167,"Room 122","R161")
    room(194,167,256,238,"IS Faculty Room","R174")
    band(185,238,[256,286,318],"IS HOD|CS HOD","T|T312")
    room(194,238,240,270,"Girls Washroom","R264")
    room(194,270,240,306,"Research & Development Center","R277")
    room(194,306,240,326,"Dept of EC","R318")
    room(297.36,289,318,305,"KSCST 118","R")
    band(347,403,[185,240,289,326],"CS Faculty Room|CSE Library 102|ISE R&D Center 103","L233|L283|L320",True)
    band(185,240,[403,487,548,610,671,732,794,857],
         "|".join(f"Room {i}" for i in range(135,142)),
         "T410|T493|T554|T616|T677|T738|T801")
    band(194,250,[326,480,633,694],"EPC Lab 1|CN Lab|Room 135 South","R382 R423|R535 R579|T",True)
    room(265,326,333,388,"EC Faculty Room","L361 R361")
    court(265,388,333,574)
    band(347,403,[326,388,449,511,572,601,633,694],
         "Room 104|Room 105|Room 106|Room 107|Girls Washroom A|SVIT Club|Room 108",
         "L381|L442|L504|L565|L578|L607|L641",True)
    band(638,694,[250,310,347],"VLSI Laboratory|HOD E&C","T304|T316")


def second():
    passage((280,96,878,113),(280,113,298,208),(384,113,401,208),
            (280,208,878,225),(364,185,553,208),(862,113,878,208),
            (364,225,396,362),(264,342,364,362),(264,282,280,342),
            (266,362,284,691),(379,362,396,691),(266,691,396,707))
    room(220,49,280,117,"Classroom 1","R111")
    band(49,96,[280,346,411,430,450,478,531,597,662,727,760,793,878],
         "Classroom 2|Classroom 3|Toilet 1|Toilet 2|Civil Classroom|Civil & Mechanical CAD Lab|AIML Lab|CSE (DS) Lab 1|CSE (AIML) Lab|DS Faculty Room 1|DS Faculty Room 2|ISE Computer Lab C",
         "B340|B352|B|B|B456|B484|B537|B603|B668|B733|B766|B871")
    room(878,49,924,225,"Library","L183")
    court(298,113,384,208)
    band(401,450,[113,154,185],"Mechanical HOD|Civil HOD","L148|L179",True)
    band(113,185,[450,500,553],"CSE (AIML) Staff Room|Data Science Staff Room","B456|B506")
    room(553,113,586,208,"Boys Common Room C","B568")
    band(586,619,[113,161,208],"Boys Toilet 1|Boys Toilet 2","T593|B604",True)
    band(220,280,[117,194,269],"Classroom 4|Classroom 5","R188|R219",True)
    band(225,282,[280,307,364],"AIML HOD|DS HOD","T301|T358")
    room(220,269,264,302,"Boys Washroom B","B")
    room(220,302,264,342,"Boys Common Room B","B")
    room(220,342,264,362,"Sangam Cultural Club","R")
    room(330,320,364,342,"Career Guidance Cell","R")
    band(225,271,[396,442,537,603,670,737,804,871,924],
         "Civil & Mechanical Staff Room|Seminar Hall|"+"|".join(f"LH-{i}" for i in range(236,242)),
         "T402|T448 T530|T597|T609 T664|T676|T743|T810|T877")
    room(396,271,442,348,"ISE Computer Lab B","L294 L341")
    polygon("lobby","Computer Lab Terrace",[(442,271),(537,271),(442,362)])
    band(220,266,[362,395,460,525,590,655,688,753],
         "IQAC Cell|LH-211|LH-210|LH-209|LH-208|ECE Library|LH-207",
         "R389|R454|R466|R531|R596|R682|R702",True)
    room(284,362,379,429,"ECE Faculty Room 2","L391 R391")
    court(284,429,379,646)
    band(396,442,[362,428,493,559,624,654,688,753],
         "LH-201|LH-202|LH-203|LH-204|Girls Washroom A|NSS Cell|LH-205",
         "L368|L434|L499|L565|L647|L681|L696",True)
    band(707,753,[266,350,396],"LH-206|Staff Room","T344|T356")


def trace_stairs(level):
    # Bounds and lift openings measured independently on each drawing, then snapped to shared structural lines.
    central, lift, south, east, main_court, south_void, east_void = [
      ((324,314,361,372),(342,333,361,352),(317,719,354,766),(870,166,916,202),(280,314,324,397),(299,719,380,766),(646,147,916,228)),
      ((286,238,318,289),(302,255,318,273),(280,574,311,613),(736,117,775,148),(250,238,286,305),(265,574,333,613),(554,102,775,169)),
      ((330,282,364,325),(348,296,364,310),(314,646,356,691),(816,144,862,177),(266,282,330,342),(284,646,379,691),(619,113,862,208))
    ][level]
    court(*main_court)
    a,b,c,d=central
    e,f,g,h=lift
    flights=[(e,h,c,d,"west",8),(a,f,e,h,"north",9)]
    if level:
        flights.append((e,b,c,f,"east",8))
    else:
        room(a,b,c,f,"Stationery Store 022","R322")
    top=b if level else f
    vertices=[(a,top),(c,top),(c,f),(e,f),(e,h),(c,h),(c,d),(a,d)] if level else [(a,f),(e,f),(e,h),(c,h),(c,d),(a,d)]
    polygon("stairs","Block B stairs",vertices,connector="S-CENTER",stairFlights=[
        dict(x=X(x),y=Y(y),w=X(r)-X(x),h=Y(s)-Y(y),direction=direction,steps=steps)
        for x,y,r,s,direction,steps in flights])
    rect("elevator",*lift,"Main Lift")
    objects[-1]["connector"]="E1"
    passage((c,f,c+4,h))
    for bounds,void,name,key,direction in [(south,south_void,"Block A stairs","S-SOUTH","north"),
                                               (east,east_void,"Block C stairs","S-EAST","west")]:
        x,y,r,s=bounds
        u,v,w,z=void
        for box in [(u,v,w,y),(u,s,w,z),(u,y,x,s),(r,y,w,s)]:
            if box[2]>box[0] and box[3]>box[1]:
                court(*box)
        rect("stairs",*bounds,name)
        objects[-1].update(connector=key,stairDirection=direction)
        if direction=="east":
            passage((r,y,[946,799,878][level],s))


# Structural grid in reference-render pixels. Each column is the same physical
# wall/shaft on the three sheets. Keep facade, wing, courts and lift registered.
structural_grid = json.loads(Path("src/lib/map/svit-grid.json").read_text())
grid_x, grid_y = structural_grid["x"], structural_grid["y"]

def interpolate(value, source, target):
    import bisect
    i = max(0,min(len(source)-2,bisect.bisect_right(source,value)-1))
    return target[i]+(value-source[i])*(target[i+1]-target[i])/(source[i+1]-source[i])

for level, (fid, left, top, right, bottom, wing, elbow) in enumerate([
    ("e5ni5f8r",213,61,1013,861,465,314),
    ("ioq2c434",194,31,857,694,403,240),
    ("hcpmi32m",220,49,924,753,442,271),
]):
    def X(x):
        return round(span*(x-left)/(right-left), 3)

    def Y(y):
        return round(span*(y-top)/(bottom-top), 3)

    url = f"/svit/level-{level}.webp"
    page = pymupdf.open(["G FLOOR.pdf","1ST FLOOR.pdf","2ND FLOOR.pdf"][level])[0]
    pix = page.get_pixmap(matrix=pymupdf.Matrix(4,4))
    sheet = Image.frombytes("RGB",(pix.width,pix.height),pix.samples)
    scale = sheet.width/(1200 if not level else 1050)
    crop = sheet.crop(tuple(round(scale*t) for t in (left,top,right,bottom))).convert("RGBA")
    floors.append(dict(id=fid,level=level,name=["Ground","First floor","Second floor"][level],
                       overlay=dict(url=url,x=0,y=0,w=span,h=span,opacity=.45,
                                    rotation=0,locked=True,visible=False)))
    diagonal = [(572,314,465,417),(493,240,403,326),(537,271,442,362)][level]
    dx,dy,wx,wy = diagonal
    hull = [(left,top),(right,top),(right,elbow),(dx,dy),(wx,wy),(wing,bottom),(left,bottom)]
    polygon("outline","",hull)
    mask = Image.new("L",crop.size)
    ImageDraw.Draw(mask).polygon([((x-left)*scale,(y-top)*scale) for x,y in hull],fill=255)
    crop.putalpha(mask)
    crop.save("public"+url,lossless=True)
    [ground,first,second][level]()
    trace_stairs(level)
    if level:
        def register(v, source, ref):
            pixel = source[0]+v*(source[-1]-source[0])/span
            return round(span*(interpolate(pixel,source,ref)-ref[0])/(ref[-1]-ref[0]),3)
        north_x = structural_grid["northX"]
        def rx(v): return register(v,columns[level],columns[0])
        def ry(v): return register(v,grid_y[level],grid_y[0])
        for obj in (o for o in objects if o["floorId"]==fid):
            columns = north_x if obj["y"]+obj["h"]/2 < Y(elbow) else grid_x
            for rect_obj in [obj,*obj.get("stairFlights",[])]:
                x,y,w,h = [rect_obj[k] for k in ("x","y","w","h")]
                rect_obj.update(x=rx(x),y=ry(y),w=round(rx(x+w)-rx(x),3),h=round(ry(y+h)-ry(y),3))
            if "points" in obj:
                obj["points"]=[[rx(x),ry(y)] for x,y in obj["points"]]
        # Use the same inverse mapping for the reference overlay and room geometry.
        mesh=[]
        for j in range(len(grid_y[0])-1):
            columns = north_x if grid_y[level][j] < elbow else grid_x
            for i in range(len(columns[0])-1):
                x0,x1=[round((q-grid_x[0][0])*crop.width/800) for q in columns[0][i:i+2]]
                y0,y1=[round((q-grid_y[0][0])*crop.height/800) for q in grid_y[0][j:j+2]]
                a,c=[(q-left)*crop.width/(right-left) for q in columns[level][i:i+2]]
                b,d=[(q-top)*crop.height/(bottom-top) for q in grid_y[level][j:j+2]]
                mesh.append(((x0,y0,x1,y1),(a,b,a,d,c,d,c,b)))
        registered_url=f"/svit/registered-{level}.webp"
        crop.transform(crop.size,Image.Transform.MESH,mesh,Image.Resampling.BICUBIC).save("public"+registered_url,lossless=True)
        floors[-1]["overlay"]["url"]=registered_url


for obj in objects:
    if obj["type"] == "obstacle":
        obj["openToSky"] = True

# Lock all 3 floors' outer L-shape hull, diagonal bevel, and south Block A stairs (S-SOUTH)
# strictly to Ground/First structural lines so zero 2m floor overhangs or shifted stair landings occur.
shared_outline = next(o["points"] for o in objects if o["floorId"] == "e5ni5f8r" and o["type"] == "outline")
elbow_y = shared_outline[2][1]  # 34.993 m
diag_x = shared_outline[3][0]   # 49.654 m
wing_x = shared_outline[4][0]   # 34.855 m
wing_y = shared_outline[4][1]   # 49.239 m

# Exact shared Block A south staircase (S-SOUTH) & flanking O.T.S. lightwells
SOUTH_X0, SOUTH_X1 = 14.37, 19.37
SOUTH_Y0, SOUTH_Y1 = 91.01, 97.51
COURT_X0, COURT_X1 = 11.89, 23.09

for fid in ("e5ni5f8r", "ioq2c434", "hcpmi32m"):
    floor_objs = [o for o in objects if o["floorId"] == fid]
    ol = next(o for o in floor_objs if o["type"] == "outline")
    ol["points"] = [list(p) for p in shared_outline]
    ol["x"], ol["y"], ol["w"], ol["h"] = 0.0, 0.0, span, span

    # Align Floor 1 & Floor 2 Block C south facade edge cleanly to elbow_y (34.993 m)
    if fid == "hcpmi32m":
        old_elbow = 33.178
        band_top = 24.5
        def map_elbow_y(val):
            if val <= band_top:
                return val
            if val <= old_elbow + 0.05:
                return round(band_top + (val - band_top) * (elbow_y - band_top) / (old_elbow - band_top), 3)
            return val
        for o in floor_objs:
            if o["type"] == "outline":
                continue
            if o["type"] == "window":
                if o["w"] > o["h"] and 32.8 <= o["y"] <= 35.2 and o["x"] >= wing_x:
                    o["y"] = round(elbow_y - o["h"] / 2, 3)
            elif o["y"] >= band_top and o["y"] < old_elbow + 0.5 and o["x"] + o["w"] > wing_x + 0.5:
                y0, y1 = map_elbow_y(o["y"]), map_elbow_y(o["y"] + o["h"])
                if y1 > y0:
                    o["y"], o["h"] = y0, round(y1 - y0, 3)
            elif o["type"] == "room" and o["name"] == "Library":
                o["h"] = round(elbow_y - o["y"], 3)
            elif o["type"] == "lobby" and o["name"] == "Computer Lab Terrace":
                o["points"] = [[round(diag_x - (elbow_y - 24.5), 3), round(elbow_y, 3)], [round(diag_x, 3), round(elbow_y, 3)], [round(wing_x, 3), round(wing_y, 3)]]
                xs, ys = zip(*o["points"])
                o["x"], o["y"], o["w"], o["h"] = min(xs), min(ys), round(max(xs)-min(xs), 3), round(max(ys)-min(ys), 3)
            elif o["type"] == "room" and o["name"] == "ISE Computer Lab B":
                if o["y"] + o["h"] > wing_y:
                    o["h"] = round(wing_y - o["y"], 3)
        # Re-snap Floor 2 corridor south wall / terrace cleanly to diag_x/elbow_y
        for o in floor_objs:
            if o["type"] == "room" and o["name"].startswith(("Civil & Mechanical Staff", "Seminar Hall", "LH-23", "LH-24")):
                o["h"] = round(elbow_y - o["y"], 3)
            if o["type"] == "window" and o["w"] > o["h"] and 32.8 <= o["y"] <= 35.2 and o["x"] >= wing_x:
                o["y"] = round(elbow_y - o["h"] / 2, 3)
    elif fid == "ioq2c434":
        for o in floor_objs:
            if o["type"] == "room" and o["name"].startswith("Room 13") and o["x"] > wing_x - 1:
                o["h"] = round(elbow_y - o["y"], 3)
            if o["type"] == "room" and o["name"] in ("Room 140", "Room 141"):
                o["h"] = round(elbow_y - o["y"], 3)
            if o["type"] == "window" and o["w"] > o["h"] and 34.8 <= o["y"] <= 35.6 and o["x"] >= wing_x:
                o["y"] = round(elbow_y - o["h"] / 2, 3)

    # Lock Block A south staircase (S-SOUTH) & its two flanking O.T.S. shafts identically across all 3 floors
    st_s = next(o for o in floor_objs if o.get("connector") == "S-SOUTH")
    st_s["x"], st_s["y"], st_s["w"], st_s["h"] = SOUTH_X0, SOUTH_Y0, round(SOUTH_X1 - SOUTH_X0, 3), round(SOUTH_Y1 - SOUTH_Y0, 3)
    for o in floor_objs:
        if o["type"] == "obstacle" and abs(o["y"] - SOUTH_Y0) < 0.2 and abs(o["h"] - 6.5) < 0.2:
            if o["x"] < SOUTH_X0:
                o["x"], o["w"] = COURT_X0, round(SOUTH_X0 - COURT_X0, 3)
            else:
                o["x"], o["w"] = SOUTH_X1, round(COURT_X1 - SOUTH_X1, 3)

# Keep the shared west and north flights clear above the stationery store.
for stair in list(objects):
    if stair.get("connector") != "S-CENTER" or len(stair["stairFlights"]) != 3:
        continue
    landing_y = stair["stairFlights"][1]["y"]
    objects.append(dict(id=stair["id"]+"-landing", floorId=stair["floorId"], type="corridor",
                        name="", x=stair["x"], y=stair["y"], w=stair["w"], h=round(landing_y-stair["y"],3)))
    stair["points"] = [[stair["x"], landing_y]] + stair["points"][3:]
    stair["h"] = round(stair["y"]+stair["h"]-landing_y,3)
    stair["y"] = landing_y
    stair["stairFlights"] = stair["stairFlights"][:2]

(out/"campus.json").write_text(json.dumps(dict(name="SVIT", floors=floors, objects=objects),
                                          indent=2)+"\n",encoding="utf8")

