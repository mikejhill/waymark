plugins {
    id("waymark.kotlin-library")
}

dependencies {
    api(libs.okhttp)
    implementation(libs.serialization.json)
    testImplementation(libs.mockwebserver)
}
