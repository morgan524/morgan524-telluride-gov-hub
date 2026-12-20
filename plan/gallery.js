// Image catalogue. Captions retain the source view or sheet designation.
// Independent photographs are concept visualizations; Town imagery is reproduced
// from the applicant's published May HARC and December Preliminary PUD exhibits.
const viewGroups=[
 ["featured","Featured views"],["massing","Massing & scale"],["street","Street & river"],["public","Public spaces"],["architecture","Design details"],["plans","Site & floor plans"],["elevations","Elevations & sections"]
];
function photo(file,title,category,credit,topic="housing",sheet=false){return {file,title,category,credit,topic,sheet}}
const cOur="Independent Carhenge concept · December 19, 2026";
const cTown="Town applicant / Design Workshop · May 2026 HARC";
const cTownModel="Independent massing model of the Town’s Dec. 16, 2026 HARC filing · not a Town exhibit · roofs modeled as simplified blocks from the Town’s elevation sheets, heights approximate · colors and trees illustrative · house and 60 ft pole shown for scale";
const cTownDec="Town applicant · Dec. 16, 2026 HARC preliminary review · supplemental aerial view";
const sOur="Independent Lot L concept · December 19, 2026";
const sTown="Town of Telluride / applicant · Dec. 17, 2026 preliminary PUD, Exhibit G";
const galleries={
 carhenge:{
  headline:"Carhenge comparison",
  kicker:"Lift 7 · Lots 34 & 34B",
  intro:"Two approaches to workforce housing, parking and a walkable neighborhood at the base of Chair 7.",
  hero:["carhenge-aerial","town-carhenge-plaza"],
  featured:{our:["carhenge-aerial","carhenge-massing-west","carhenge-promenade","carhenge-gables"],town:["town-carhenge-aerial-dec-2","town-carhenge-model-above-v2","town-carhenge-model-southwest-v2","town-carhenge-bridge"]},
  our:[
   photo("carhenge-promenade","Main residential promenade","public",cOur+" · illustrative render"),
   photo("carhenge-aerial","Aerial neighborhood view","massing",cOur+" · illustrative render"),
   photo("carhenge-aerial-line","Aerial line drawing · whole site in its surroundings","massing",cOur+" · line drawing"),
   photo("carhenge-chair-real","Chair 7 pedestrian approach","street",cOur+" · illustrative render","parking"),
   photo("carhenge-gables","South B · paired full-height gables","architecture",cOur+" · illustrative render"),
   photo("carhenge-massing-river","Coordinated model · river approach","massing",cOur+" · V-01G"),
   photo("carhenge-massing-west","Coordinated model · western approach","massing",cOur+" · V-02G"),
   photo("carhenge-bay-detail","South B · solid projecting bay","architecture",cOur+" · V-12G"),
   photo("carhenge-south-front","South B · symmetrical paired gables","architecture",cOur+" · V-11G"),
   photo("carhenge-chair-grade","Chair 7 · grade-level access","street",cOur+" · V-05G","parking"),
   photo("carhenge-chair-elevated","Chair 7 · elevated walkway","street",cOur+" · V-09G","parking"),
   photo("carhenge-setbacks","South A · recessed third floor","architecture",cOur+" · V-10G"),
   photo("carhenge-plaza-model","Promenade · architectural model","public",cOur+" · V-03G"),
   photo("carhenge-eastward","South courtyard · eastward","public",cOur+" · V-04G"),
   photo("carhenge-north","North arrival and separated circulation","street",cOur+" · V-06G","parking"),
   photo("carhenge-porch","Ground-floor porch privacy","architecture",cOur+" · V-07G"),
   photo("carhenge-podium","Podium perimeter and building scale","massing",cOur+" · V-08G"),
   photo("carhenge-plan","Current site and access plan","plans",cOur+" · plan drawing","parking",true),
   photo("carhenge-parking","Lower parking layout","plans",cOur+" · parking test fit","parking",true),
   photo("carhenge-gable-section","South hillside and gable sections","elevations",cOur+" · A-109A","housing",true),
   photo("carhenge-south-elevations","South courtyard elevations","elevations",cOur+" · A-311","housing",true),
   photo("carhenge-hillside-elevations","South uphill and end elevations","elevations",cOur+" · A-312","housing",true),
   photo("carhenge-materials","Mountain-town exterior materials","architecture",cOur+" · A-316","housing",true),
   photo("carhenge-railing","Exterior rails and porch privacy","architecture",cOur+" · A-315","housing",true)
  ],
  town:[
   photo("town-carhenge-plaza","Community plaza and park","public",cTown+" · p. 17"),
   photo("town-carhenge-river","Across the San Miguel River","street",cTown+" · p. 18"),
   photo("town-carhenge-aerial-dec-2","Town aerial view · whole project, December 2026 design","massing",cTownDec+" · p. 39","housing",true),
   Object.assign(photo("town-carhenge-bridge","View from Tomboy Bridge · May 2026 design","massing",cTown+" · p. 16","parking"),{also:["street"]}),
   photo("town-carhenge-model-above-v2","Whole site from above · independent massing model","massing",cTownModel),
   photo("town-carhenge-model-southwest-v2","Aerial from the south-west · independent massing model","massing",cTownModel),
   Object.assign(photo("town-carhenge-plan","Proposed site plan · May 2026 design","plans",cTown+" · Exhibit C, p. 8","housing",true),{also:["massing"]}),
   photo("town-carhenge-heights","Conceptual building height / massing study","massing",cTown+" · p. 11","housing",true),
   Object.assign(photo("town-carhenge-section","Site section · building heights","elevations",cTown+" · p. 12","housing",true),{also:["massing"]}),
   photo("town-carhenge-evolution","Town design evolution · Sep. 2025 vs. May 2026","massing",cTown+" · p. 19; earlier views shown for historical context","housing",true),
   photo("town-carhenge-public-space","Site character and public space inspiration","public",cTown+" · p. 9; precedent imagery","housing",true),
   photo("town-carhenge-site-materials","Site material references","public",cTown+" · p. 10; precedent imagery","housing",true),
   photo("town-carhenge-character","Architectural character references","architecture",cTown+" · p. 13; precedent imagery","housing",true),
   photo("town-carhenge-materials","Proposed material palette","architecture",cTown+" · p. 14","housing",true),
   photo("town-carhenge-floors","Architectural floor plans · five levels and roof","plans",cTown+" · p. 15","parking",true)
  ]
 },
 shandoka:{
  headline:"Shandoka Lot L comparison",
  kicker:"Mahoney Drive · Black Bear Road",
  intro:"Compare a shallow parking structure topped by a neighborhood park with the Town’s larger parking and housing complex.",
  hero:["shandoka-aerial","town-lotl-187"],
  featured:{our:["shandoka-mahoney","shandoka-black-bear","shandoka-river","shandoka-field"],town:["town-lotl-174","town-lotl-176","town-lotl-180","town-lotl-188"]},
  our:[
   photo("shandoka-aerial","Aerial · rooftop field and existing neighborhood","massing",sOur+" · photo-informed visualization"),
   photo("shandoka-massing-context","Neighborhood massing · coordinated model","massing",sOur+" · p. 23"),
   photo("shandoka-massing-roof","Roof landscape · coordinated model","massing",sOur+" · p. 24"),
   photo("shandoka-mahoney","Mahoney Drive · arrival and vehicle access","street",sOur+" · p. 26","parking"),
   photo("shandoka-black-bear","Black Bear Road · existing sheds","street",sOur+" · p. 27"),
   photo("shandoka-river","River frontage · Hanging Flume and existing trail","street",sOur+" · p. 28"),
   photo("shandoka-under-flume","River trail · inset upper brace connections","architecture",sOur+" · p. 29","engineering"),
   photo("shandoka-brackets","Hanging Flume · timber and steel brackets","architecture",sOur+" · p. 31","engineering"),
   photo("shandoka-pavilion","Rooftop pavilion and two restrooms","public",sOur+" · p. 32"),
   photo("shandoka-field","Community recreation · natural-grass field","public",sOur+" · p. 33"),
   photo("shandoka-roof","Roof landscape plan · centered field and gardens","public",sOur+" · p. 13","housing",true),
   photo("shandoka-survey","Survey overlay · footprint and utilities","plans",sOur+" · p. 6","parking",true),
   photo("shandoka-parking","Lower parking plan · 204 marked positions","plans",sOur+" · p. 9","parking",true),
   photo("shandoka-upper","Upper parking plan · 186 marked positions","plans",sOur+" · p. 10","parking",true),
   photo("shandoka-lower-columns","Lower parking · aligned columns","plans",sOur+" · p. 11","engineering",true),
   photo("shandoka-upper-columns","Upper parking · aligned columns","plans",sOur+" · p. 12","engineering",true),
   photo("shandoka-section","South wall and retained utility strip section","elevations",sOur+" · p. 14","engineering",true),
   photo("shandoka-brace-section","Flume supports · inset nodes and paired posts","elevations",sOur+" · p. 17","engineering",true),
   photo("shandoka-river-elevation","River and Black Bear elevations","elevations",sOur+" · p. 19","housing",true),
   photo("shandoka-street-elevation","Mahoney Drive and Shandoka elevations","elevations",sOur+" · p. 20","housing",true),
   photo("shandoka-ramp-profiles","East access · vehicle ramp profiles","elevations",sOur+" · p. 21","parking",true),
   photo("shandoka-landscape-edge","Black Bear Road · foundation-sensitive landscape","architecture",sOur+" · p. 8","housing",true)
  ],
  town:[
   ...[
    [187,"Bird’s-eye looking northwest"],[188,"Bird’s-eye looking southwest"],[189,"Bird’s-eye context looking southwest"],[190,"Bird’s-eye · northwest corner"],[191,"Bird’s-eye · southeast corner"],[192,"Bird’s-eye · southwest corner"]
   ].map(([n,title])=>photo("town-lotl-"+n,title,"massing",sTown+" · p. "+n)),
   ...[
    [173,"Bridge and river · southwest view"],[174,"Across Mahoney Drive"],[175,"Street perspective · northwest"],[176,"Street perspective · northeast"],[177,"River-side housing · southeast"],[178,"River-side housing · southwest"],[179,"River trail · southeast"],[180,"View from the river corridor"],[181,"Street perspective · northeast"]
   ].map(([n,title])=>photo("town-lotl-"+n,title,"street",sTown+" · p. "+n)),
   ...[
    [182,"Building 4 · looking northwest"],[183,"Buildings 3 and 4 · looking southeast"],[184,"Building 3 · looking west"],[185,"Building 3 · looking southwest"],[186,"Building 3 · looking southeast"]
   ].map(([n,title])=>photo("town-lotl-"+n,title,"architecture",sTown+" · p. "+n)),
   photo("town-lotl-180","Landscaped river corridor","public",sTown+" · p. 180"),
   photo("town-lotl-187","Roof and surrounding public-facing spaces","public",sTown+" · p. 187"),
   ...[
    [167,"Building 1 · east and west elevations"],[168,"Building 1 · north and south elevations"],[169,"Building 2 · elevations"],[170,"Building 3 · elevations"],[171,"Building 4 · elevations"],[172,"Site and building height plan"]
   ].map(([n,title])=>photo("town-lotl-"+n,title,n===172?"plans":"elevations",sTown+" · p. "+n,"housing",true)),
   photo("town-lotl-site-plan","Illustrative site plan","plans",sTown+" · Exhibit D, sheet L0-02","housing",true),
   photo("town-lotl-plan-above","Above-grade plan · buildings and site coverage","plans",sTown+" · Exhibit D, sheet PZ-01","parking",true),
   photo("town-lotl-plan-below","Below-grade garage plan · site coverage","plans",sTown+" · Exhibit D, sheet PZ-02","parking",true)
  ]
 }
};
