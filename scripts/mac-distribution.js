'use strict';
const path=require('node:path');
const {execFileSync}=require('node:child_process');

// Only release builds use these values. A locally installed preview never
// auto-discovers or imports a developer's signing identity.
function configureMac(config,env=process.env){
  const keys=['CSC_LINK','CSC_KEY_PASSWORD','APPLE_ID','APPLE_APP_SPECIFIC_PASSWORD','APPLE_TEAM_ID'];
  const missing=keys.filter(key=>!env[key]?.trim());
  if(missing.length===keys.length&&env.REQUIRE_MAC_NOTARIZATION!=='true')return false;
  if(missing.length)throw Error('Incomplete Apple signing configuration. Missing '+missing.join(', '));
  if(!/^[A-Z0-9]{10}$/.test(env.APPLE_TEAM_ID))throw Error('Invalid Apple Team ID');
  if(env.GITHUB_EVENT_NAME?.startsWith('pull_request'))throw Error('Developer ID builds require a trusted release context');
  config.forceCodeSigning=true;
  config.mac={...config.mac,identity:env.APPLE_TEAM_ID,type:'distribution',hardenedRuntime:true,
    notarize:true,artifactName:'CompanionDesk-${version}-${arch}.${ext}'};
  config.extraMetadata={...config.extraMetadata,companiondeskSigning:'developer-id'};
  config.afterSign=async context=>{
    const app=path.join(context.appOutDir,context.packager.appInfo.productFilename+'.app');
    verifyMac(app);
  };
  return true;
}
function verifyMac(app,run=execFileSync){
  run('/usr/bin/codesign',['--verify','--strict','--deep',app]);
  run('/usr/bin/xcrun',['stapler','validate',app]);
  run('/usr/sbin/spctl',['--assess','--type','execute',app]);
}
module.exports={configureMac,verifyMac};
