import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { TOTP, Secret } from "otpauth";

const { VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: anon, ERP_TEST_SERVICE_KEY: key } = process.env;
assert.equal(url, "https://koslcdoqbnojavhoyhdu.supabase.co");
assert(anon && key, "Use the configured staging credentials.");
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const client = () => createClient(url, anon, options);
const admin = createClient(url, key, options);
const read = async (request) => {
  const { data, error } = await request;
  if(error) throw new Error(error.code + ": " + error.message);
  return data;
};
const fixtures = [];
let business;
let checkoutFixture;
const password = randomUUID() + "Y!2";
async function createUser(){
  const email = "erp-qa-" + randomUUID() + "@example.com";
  const {user} = await read(admin.auth.admin.createUser({email, password, email_confirm:true,user_metadata:{full_name:"QA fixture"}}));
  fixtures.push(user.id);
  const session = client();
  await read(session.auth.signInWithPassword({email,password}));
  return {session,user,email};
}
try {
  assert.equal((await read(client().from("modules").select("id"))).length, 22);
  assert.equal((await client().from("profiles").select("full_name")).error?.code, "42501");
  const owner=await createUser();
  const staff=await createUser();
  const checkout = {name:"ERP automated test",industry:"Custom",modules:["email"],total:300};
  const denied = await owner.session.functions.invoke("checkout", {body:checkout});
  assert.equal(denied.error?.context?.status,403);
  const id=owner.user.id;
  const row=await read(admin.from("businesses").insert({owner_id:id,name:"ERP QA "+randomUUID(),industry:"Custom",modules:["email"],monthly:300,status:"active"}).select("id").single());
  business=row.id;
  assert.equal((await read(owner.session.from("profiles").select("full_name").single())).full_name,"QA fixture");
  await read(owner.session.from("profiles").update({full_name:"Test owner"}).eq("user_id",id));
  assert.equal((await read(staff.session.from("profiles").select("user_id"))).length,1);
  assert.deepEqual(await read(staff.session.from("businesses").select("id").eq("id",business)),[]);
  await read(owner.session.rpc("set_member",{workspace:business,member_email:staff.email,member_role:"staff"}));
  await read(staff.session.rpc("claim_invitations"));
  await read(owner.session.rpc("save_settings",{workspace:business,details:{name:"ERP QA settings",receipt_footer:"Test footer"}}));
  assert((await staff.session.rpc("save_settings",{workspace:business,details:{name:"Denied"}})).error);
  const mailbox=await read(owner.session.rpc("save_mail",{workspace:business,details:{recipient:staff.email,subject:"ERP QA",body:"Internal fixture",send:true}}));
  assert.equal(mailbox.status,"internal");
  assert.equal((await read(staff.session.from("mail").select("subject").eq("id",mailbox.id).single())).subject,"ERP QA");
  const enrolled=await read(owner.session.auth.mfa.enroll({factorType:"totp"}));
  const totp=new TOTP({secret:Secret.fromBase32(enrolled.totp.secret)});
  await read(owner.session.auth.mfa.challengeAndVerify({factorId:enrolled.id,code:totp.generate()}));
  const fresh=client();
  await read(fresh.auth.signInWithPassword({email:owner.email,password}));
  assert.equal((await fresh.from("profiles").select("*")).error?.code,"PT403");
  await read(fresh.auth.mfa.challengeAndVerify({factorId:enrolled.id,code:totp.generate()}));
  await read(fresh.from("profiles").select("full_name").single());
  if (process.env.STRIPE_SECRET_KEY?.startsWith("sk_test_") && process.env.PGPASSWORD) {
    // Verify the hosted sandbox URL and expire the session without entering payment details.
    checkoutFixture=owner.user.id;
    const result=await read(fresh.functions.invoke("checkout",{body:checkout}));
    assert.equal(new URL(result.url).hostname,"checkout.stripe.com");
    const sessionId=result.url.match(/cs_test_[a-zA-Z0-9]+/)?.[0];
    assert(sessionId,"Checkout returned a sandbox session");
    const expired=await fetch("https://api.stripe.com/v1/checkout/sessions/"+sessionId+"/expire",{
      method:"POST",headers:{Authorization:"Bearer "+process.env.STRIPE_SECRET_KEY},
    });
    assert(expired.ok,"Sandbox session cleanup failed");
    console.log("Live Stripe sandbox created and expired a verified checkout session.");
  }
  const { session }=await read(fresh.auth.getSession());
  await read(fresh.auth.signOut({scope:"local"}));
  const revoked=createClient(url,anon,{...options,global:{headers:{Authorization:"Bearer "+session.access_token}}});
  assert.equal((await revoked.from("profiles").select("*")).error?.code,"PT401");
  const link=await read(admin.auth.admin.generateLink({type:"recovery",email:staff.email}));
  await read(client().auth.verifyOtp({token_hash:link.properties.hashed_token,type:"recovery"}));
  console.log("Live Supabase passed catalog, signup-profile trigger, tenant access, staff settings denial, internal mail, MFA REST enforcement, revocation and recovery token.");
} finally {
  if(checkoutFixture)
    execFileSync("psql",["-X","-w","-v","ON_ERROR_STOP=1","-c",
      "delete from erp_private.quotes where owner_id='"+checkoutFixture+"' and business_name='ERP automated test' and subscription is null"],{stdio:"ignore"});
  if(business) {
    await read(admin.from("mail").delete().eq("business_id",business));
    await read(admin.from("businesses").delete().eq("id",business));
  }
  for(const id of fixtures) await read(admin.auth.admin.deleteUser(id));
}
