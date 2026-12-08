// DROP: MingDepthEffects and every MingCoreDepth* / screen-space occlusion pass.
// sylDepthAvailability is declared and never sampled as a depth texture.
// DROP: VRCLightVolumes, MingLightVolumesBridge, performance tiers, bake and editor shaders.

export const SYL_UNIFORMS = `
uniform float sylFormShadowOverride;
uniform float sylFormShadowMidPoint;
uniform float sylFormShadowSoftness;
uniform float sylFormShadow2ndEnabled;
uniform vec3 sylFormShadow2ndColor;
uniform float sylFormShadow2ndMidPoint;
uniform float sylFormShadow2ndSoftness;
uniform float sylIndirectStrength;
uniform float sylAdditionalLightIntensity;
uniform float sylLitBrightness;
uniform vec4 sylBaseHsvg;
uniform float sylBaseHsvgEnabled;
uniform vec3 sylEdgeRimColor;
uniform float sylEdgeRimStrength;
uniform float sylEdgeRimBorder;
uniform float sylEdgeRimSoftness;
uniform vec3 sylToonSpecularColor;
uniform float sylToonSpecularStrength;
uniform float sylToonSpecularSmoothness;
uniform float sylToonSpecularThreshold;
uniform float sylToonSpecularSoftness;
uniform float sylMatcapStrength;
uniform float sylEmissionIntensity;
uniform float sylDepthAvailability;
#ifdef SYL_FACE_SDF
uniform sampler2D sylFaceSdfMap;
uniform float sylFaceSdfThresholdOffset;
uniform float sylFaceSdfSoftness;
uniform float sylFaceSdfShadowAmount;
uniform float sylFaceSdfHorizontalStrength;
uniform float sylFaceSdfVerticalStrength;
uniform float sylFaceSdfAuthoring;
uniform float sylFaceSdfMode;
#endif
#ifdef SYL_GLITTER
uniform vec3 sylGlitterColor;
uniform float sylGlitterStrength;
uniform float sylGlitterDensity;
uniform float sylGlitterSize;
uniform float sylGlitterSpeed;
uniform float sylGlitterTime;
#endif
`;

export const SYL_FUNCS = `
float sylBand(float value, float border, float blur) {
  float halfBlur = max(max(blur, 0.0) * 0.5, clamp(fwidth(value) * 1.5, 0.001, 0.05));
  return smoothstep(border - halfBlur, border + halfBlur, value);
}

vec3 sylHsvg(vec3 color, vec4 hsvg) {
  vec4 K = vec4(0.0, -1.0, 2.0, -3.0) / 3.0;
  vec4 P = mix(vec4(color.bg, K.wz), vec4(color.gb, K.xy), step(color.b, color.g));
  vec4 Q = mix(vec4(P.xyw, color.r), vec4(color.r, P.yzx), step(P.x, color.r));
  float d = Q.x - min(Q.w, Q.y);
  float e = 1.0e-5;
  float h = abs(Q.z + (Q.w - Q.y) / (6.0 * d + e));
  float sat = d / (Q.x + e);
  h = fract(h + hsvg.x);
  sat = clamp(sat * hsvg.y, 0.0, 1.0);
  float val = Q.x * hsvg.z;
  vec3 rgb = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  return pow(max(val * mix(vec3(1.0), rgb, sat), 0.0), vec3(max(hsvg.w, 1.0e-3)));
}

#ifdef SYL_FACE_SDF
float sylDecodePersistent(float encoded) {
  return step(0.5, sylFaceSdfAuthoring) * saturate((0.10 - encoded) / 0.09);
}

float sylDecodeThreshold(float encoded) {
  float persistent = saturate((0.10 - encoded) / 0.09);
  float regular = saturate((encoded - 0.125) / 0.875);
  float authored = mix(regular, 0.075, persistent);
  return mix(encoded, authored, step(0.5, sylFaceSdfAuthoring));
}

float sylFaceLit(vec3 lightView, float fallback) {
  vec3 lightWorld = normalize(transpose(mat3(viewMatrix)) * lightView);
  vec3 faceForward = normalize(mat3(modelMatrix) * vec3(0.0, 0.0, 1.0));
  vec3 faceUp = normalize(mat3(modelMatrix) * vec3(0.0, 1.0, 0.0));
  faceUp = normalize(faceUp - faceForward * dot(faceUp, faceForward));
  vec3 faceRight = normalize(cross(faceUp, faceForward));
  float front = dot(lightWorld, faceForward);
  float lateral = dot(lightWorld, faceRight);
  float vertical = dot(lightWorld, faceUp);
  float horizontalLength = max(length(vec2(front, lateral)), 1.0e-4);
  float verticalLength = max(length(vec2(front, vertical)), 1.0e-4);
  float horizontalPhase = saturate(0.5 + 0.5 * front / horizontalLength);
  float verticalPhase = saturate(0.5 + 0.5 * front / verticalLength);
  float horizontalSelector = smoothstep(-0.03, 0.03, lateral / horizontalLength);
  float verticalSelector = smoothstep(-0.03, 0.03, vertical / verticalLength);
  float singleChannel = step(0.5, sylFaceSdfMode);
  vec2 sdfUv = uv;
  sdfUv.x = mix(sdfUv.x, 1.0 - sdfUv.x, singleChannel * step(0.0, lateral));
  vec4 sdfSample = texture2D(sylFaceSdfMap, sdfUv);
  float packedH = mix(sylDecodeThreshold(sdfSample.r), sylDecodeThreshold(sdfSample.g), horizontalSelector);
  float horizontalThreshold = mix(packedH, sylDecodeThreshold(sdfSample.r), singleChannel);
  float verticalThreshold = mix(sylDecodeThreshold(sdfSample.a), sylDecodeThreshold(sdfSample.b), verticalSelector);
  float packedP = mix(sylDecodePersistent(sdfSample.r), sylDecodePersistent(sdfSample.g), horizontalSelector);
  float horizontalPersistent = mix(packedP, sylDecodePersistent(sdfSample.r), singleChannel);
  float verticalPersistent = mix(sylDecodePersistent(sdfSample.a), sylDecodePersistent(sdfSample.b), verticalSelector);
  float verticalDirectionWeight = saturate(abs(vertical) / max(abs(vertical) + abs(lateral), 1.0e-4));
  float verticalWeight = verticalDirectionWeight * saturate(sylFaceSdfVerticalStrength);
  verticalWeight *= 1.0 - singleChannel;
  float influence = 1.0 - (1.0 - saturate(sylFaceSdfHorizontalStrength)) * (1.0 - verticalWeight);
  float signalVerticalWeight = verticalWeight / max(influence, 1.0e-4);
  float blendedPhase = mix(horizontalPhase, verticalPhase, signalVerticalWeight);
  float blendedThreshold = saturate(mix(horizontalThreshold, verticalThreshold, signalVerticalWeight) + sylFaceSdfThresholdOffset);
  float persistentLight = mix(horizontalPersistent, verticalPersistent, signalVerticalWeight);
  blendedPhase = mix(1.0, blendedPhase, saturate(sylFaceSdfShadowAmount));
  float effectiveThreshold = mix(blendedThreshold, -1.0, persistentLight);
  float softness = max(sylFaceSdfSoftness / (1.0 + 6.0 * max(sylFaceSdfSoftness, 0.0)), 0.001);
  float baseSignal = blendedPhase - effectiveThreshold;
  softness = max(softness, min(fwidth(baseSignal), 0.05));
  float expandedPhase = mix(-softness, 1.0 + softness, blendedPhase);
  float lit = smoothstep(-softness, softness, expandedPhase - effectiveThreshold);
  return mix(fallback, lit, step(1.0e-4, influence));
}
#endif

#ifdef SYL_GLITTER
float sylGlitterSpark(vec2 glitterUv) {
  vec2 cell = floor(glitterUv * sylGlitterDensity + sylGlitterTime * sylGlitterSpeed);
  float n = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
  return smoothstep(1.0 - sylGlitterSize, 1.0, n);
}
#endif
`;

export const SYL_COL = `vec3 sylN = normalize(normal);
  vec3 sylL = vec3(0.0, 0.0, 1.0);
  vec3 sylLightColor = vec3(1.0);
  #if NUM_DIR_LIGHTS > 0
    sylL = directionalLights[0].direction;
    sylLightColor = directionalLights[0].color;
  #endif
  float sylNdl = dot(sylN, sylL);
  float sylBorder = mix(-material.shadingShift, sylFormShadowMidPoint, sylFormShadowOverride);
  float sylBlur = mix(max(1.0 - shadingToonyFactor, 0.001) * 2.0, max(sylFormShadowSoftness, 0.001), sylFormShadowOverride);
  float sylBand1 = sylBand(sylNdl, sylBorder, sylBlur);
  float sylBand2 = sylBand(sylNdl, sylFormShadow2ndMidPoint, sylFormShadow2ndSoftness);
  vec3 sylShade = mix(material.shadeColor, sylHsvg(material.shadeColor, sylBaseHsvg), sylBaseHsvgEnabled);
  vec3 sylSecond = sylShade * sylFormShadow2ndColor;
  sylShade = mix(sylShade, mix(sylSecond, sylShade, sylBand2), sylFormShadow2ndEnabled);
  #ifdef SYL_FACE_SDF
    sylBand1 = sylFaceLit(sylL, sylBand1);
  #endif
  vec3 sylLit = mix(sylShade, material.diffuseColor, sylBand1);
  #ifdef V0_COMPAT_SHADE
    sylLit = min(sylLit, material.diffuseColor);
  #endif
  vec3 sylAdd = vec3(0.0);
  #if NUM_DIR_LIGHTS > 1
    for (int sylI = 1; sylI < NUM_DIR_LIGHTS; sylI++) {
      sylAdd += material.diffuseColor * directionalLights[sylI].color * saturate(dot(sylN, directionalLights[sylI].direction));
    }
  #endif
  #if NUM_POINT_LIGHTS > 0
    for (int sylP = 0; sylP < NUM_POINT_LIGHTS; sylP++) {
      IncidentLight sylPoint;
      getPointLightInfo(pointLights[sylP], geometryPosition, sylPoint);
      sylAdd += material.diffuseColor * sylPoint.color * saturate(dot(sylN, sylPoint.direction));
    }
  #endif
  #if NUM_SPOT_LIGHTS > 0
    for (int sylS = 0; sylS < NUM_SPOT_LIGHTS; sylS++) {
      IncidentLight sylSpot;
      getSpotLightInfo(spotLights[sylS], geometryPosition, sylSpot);
      sylAdd += material.diffuseColor * sylSpot.color * saturate(dot(sylN, sylSpot.direction));
    }
  #endif
  vec3 sylH = normalize(sylL + normalize(vViewPosition));
  float sylSpec = pow(saturate(dot(sylN, sylH)), mix(8.0, 128.0, sylToonSpecularSmoothness));
  float sylSpecBand = smoothstep(sylToonSpecularThreshold - sylToonSpecularSoftness, sylToonSpecularThreshold + sylToonSpecularSoftness, sylSpec);
  vec3 col = sylLightColor * BRDF_Lambert(sylLit) * sylLitBrightness;
  col += sylAdd * RECIPROCAL_PI * sylAdditionalLightIntensity;
  col += reflectedLight.indirectDiffuse * sylIndirectStrength;
  col += sylToonSpecularColor * sylSpecBand * sylToonSpecularStrength * sylLightColor;
  col += vec3(sylDepthAvailability * 0.0);`;

export const SYL_RIM = `vec3 rim = parametricRimColorFactor * pow( saturate( 1.0 - dot( viewDir, normal ) + parametricRimLiftFactor ), parametricRimFresnelPowerFactor );
  rim += sylEdgeRimColor * sylBand(saturate(dot(viewDir, normalize(normal))), sylEdgeRimBorder, sylEdgeRimSoftness) * sylEdgeRimStrength;`;

export const SYL_MATCAP = "rim += matcapFactor * matcap * sylMatcapStrength;";

export const SYL_EMISSION = `col += totalEmissiveRadiance * sylEmissionIntensity;
#ifdef SYL_GLITTER
  col += sylGlitterColor * sylGlitterSpark(uv) * sylGlitterStrength;
#endif`;
